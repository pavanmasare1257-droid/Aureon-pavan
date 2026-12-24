package com.aureon.ai;

import android.Manifest;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;

/**
 * "Phone storage: 'Other' kya hai" — Capacitor bridge for AureonStorageScanner.
 * Scans the shared/external storage tree (not other apps' private data — Android doesn't
 * allow that to any app) and reports the same categories Settings > Storage shows, plus
 * an actual file list for "Other" so the owner can see what to delete.
 *
 * Needs "All files access" on Android 11+ (MANAGE_EXTERNAL_STORAGE) to see every folder,
 * not just Downloads/Pictures/etc — without it, scanning silently covers less and the UI
 * says so. getStatus() lets the UI show "grant access" vs "scan" accordingly.
 */
@CapacitorPlugin(name = "AureonStorage")
public class AureonStoragePlugin extends Plugin {

    // Never list/delete our own app's files, even though they live under external storage.
    private Set<String> ownSkipNames() {
        Set<String> s = new HashSet<>();
        s.add(getContext().getPackageName());
        return s;
    }

    private boolean hasAllFilesAccess() {
        if (Build.VERSION.SDK_INT >= 30) return Environment.isExternalStorageManager();
        return getContext().checkSelfPermission(Manifest.permission.READ_EXTERNAL_STORAGE) == PackageManager.PERMISSION_GRANTED;
    }

    @PluginMethod
    public void getStatus(PluginCall call) {
        JSObject r = new JSObject();
        r.put("hasAllFilesAccess", hasAllFilesAccess());
        r.put("sdk", Build.VERSION.SDK_INT);
        call.resolve(r);
    }

    /** Opens the system "All files access" settings screen for this app (Android 11+). */
    @PluginMethod
    public void requestAllFilesAccess(PluginCall call) {
        try {
            if (Build.VERSION.SDK_INT >= 30) {
                Intent i = new Intent(android.provider.Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION,
                        Uri.parse("package:" + getContext().getPackageName()));
                getActivity().startActivity(i);
            }
            call.resolve(new JSObject().put("opened", true));
        } catch (Exception e) {
            call.reject("settings screen nahi khul paya: " + e.getMessage());
        }
    }

    @PluginMethod
    public void scan(PluginCall call) {
        if (!hasAllFilesAccess()) {
            call.reject("All files access nahi diya — requestAllFilesAccess() call karein pehle");
            return;
        }
        try {
            int maxFiles = call.getInt("maxFiles", 0);
            File root = Environment.getExternalStorageDirectory();
            AureonStorageScanner.ScanResult r = AureonStorageScanner.scan(root, ownSkipNames(), maxFiles);

            JSObject out = new JSObject();
            JSObject cats = new JSObject();
            for (java.util.Map.Entry<String, Long> e : r.categoryBytes.entrySet()) cats.put(e.getKey(), e.getValue());
            out.put("categoryBytes", cats);
            out.put("scannedFiles", r.scannedFiles);
            out.put("skippedUnreadable", r.skippedUnreadable);
            out.put("otherFiles", toArr(r.otherFiles, root.getPath()));
            out.put("largestFiles", toArr(r.largestFiles, root.getPath()));
            call.resolve(out);
        } catch (Exception e) {
            call.reject("scan fail hua: " + e.getMessage());
        }
    }

    private JSArray toArr(List<AureonStorageScanner.FileEntry> list, String rootPath) {
        JSArray arr = new JSArray();
        for (AureonStorageScanner.FileEntry f : list) {
            JSObject o = new JSObject();
            o.put("path", f.path);
            o.put("displayPath", f.path.startsWith(rootPath) ? f.path.substring(rootPath.length()) : f.path);
            o.put("size", f.size);
            o.put("mtime", f.mtime);
            arr.put(o);
        }
        return arr;
    }

    /** Deletes only files the JS side explicitly listed (owner already confirmed in the UI). */
    @PluginMethod
    public void deleteFiles(PluginCall call) {
        if (!hasAllFilesAccess()) { call.reject("All files access nahi hai"); return; }
        JSArray pathsArr = call.getArray("paths");
        if (pathsArr == null) { call.reject("paths[] zaroori hai"); return; }
        List<String> paths = new ArrayList<>();
        try { for (Object o : pathsArr.toList()) paths.add(String.valueOf(o)); } catch (Exception e) { call.reject("paths parse error"); return; }
        File root = Environment.getExternalStorageDirectory();
        AureonStorageScanner.DeleteResult res = AureonStorageScanner.deletePaths(root, paths);
        JSObject out = new JSObject();
        out.put("deleted", new JSArray(res.deleted));
        out.put("refused", new JSArray(res.refused));
        out.put("errors", new JSArray(res.errors));
        call.resolve(out);
    }
}
