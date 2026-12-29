package com.aureon.ai;

import java.io.File;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Comparator;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

/**
 * Pure file-walking logic (no Android APIs) so it is unit-testable with plain javac.
 * Classifies every file into the same buckets Android's own Settings > Storage shows
 * (Images/Videos/Apps(APKs)/Documents/Audio/System) and puts everything else into
 * "Other" — exactly the bucket the phone's own screen never lets you open.
 *
 * Android's own "System"/"Apps" sizes (app code + app-private data) are NOT visible to
 * a normal app via file scanning (scoped storage) — this scanner only sees the shared/
 * external storage tree (Environment.getExternalStorageDirectory() on Android, passed in
 * as `root`). So "Other" here means: shared storage files that aren't photos/videos/
 * audio/documents/APKs — WhatsApp/Telegram media+backups, downloads, caches, logs,
 * .nomedia-hidden folders, unknown extensions, etc. That matches what usually bloats a
 * phone's real "Other" number day to day, even though it can't see app-private data.
 */
public class AureonStorageScanner {

    public static class FileEntry {
        public final String path; public final long size; public final long mtime;
        public FileEntry(String path, long size, long mtime) { this.path = path; this.size = size; this.mtime = mtime; }
    }

    public static class ScanResult {
        public final Map<String, Long> categoryBytes = new HashMap<>();
        public final List<FileEntry> otherFiles = new ArrayList<>();   // sorted, largest first
        public final List<FileEntry> largestFiles = new ArrayList<>(); // across ALL categories, largest first
        public int scannedFiles = 0;
        public int skippedUnreadable = 0;
    }

    private static final Set<String> IMAGE_EXT = setOf("jpg", "jpeg", "png", "gif", "webp", "heic", "heif", "bmp", "svg");
    private static final Set<String> VIDEO_EXT = setOf("mp4", "mkv", "mov", "3gp", "webm", "avi", "m4v");
    private static final Set<String> AUDIO_EXT = setOf("mp3", "m4a", "aac", "wav", "ogg", "flac", "opus", "amr");
    private static final Set<String> DOC_EXT = setOf("pdf", "doc", "docx", "xls", "xlsx", "ppt", "pptx", "txt", "csv", "epub");
    private static final Set<String> APK_EXT = setOf("apk", "apks", "xapk", "obb");

    private static Set<String> setOf(String... items) { return new HashSet<>(Arrays.asList(items)); }

    private static String ext(String name) {
        int i = name.lastIndexOf('.');
        return (i < 0 || i == name.length() - 1) ? "" : name.substring(i + 1).toLowerCase(java.util.Locale.ROOT);
    }

    private static String category(String name) {
        String e = ext(name);
        if (IMAGE_EXT.contains(e)) return "Images";
        if (VIDEO_EXT.contains(e)) return "Videos";
        if (AUDIO_EXT.contains(e)) return "Audio";
        if (DOC_EXT.contains(e)) return "Documents";
        if (APK_EXT.contains(e)) return "APKs";
        return "Other";
    }

    /**
     * Walk `root`. `skipDirNames` lets the caller exclude paths it doesn't want touched
     * (e.g. Android/data/<ownPackage> if you don't want your own app's files listed).
     * `maxFiles` caps work on huge storages (0 = no cap).
     */
    public static ScanResult scan(File root, Set<String> skipDirNames, int maxFiles) {
        ScanResult r = new ScanResult();
        List<FileEntry> all = new ArrayList<>();
        walk(root, r, all, skipDirNames, maxFiles);
        all.sort(Comparator.comparingLong((FileEntry f) -> f.size).reversed());
        r.largestFiles.addAll(all.subList(0, Math.min(200, all.size())));
        r.otherFiles.sort(Comparator.comparingLong((FileEntry f) -> f.size).reversed());
        if (r.otherFiles.size() > 500) r.otherFiles.subList(500, r.otherFiles.size()).clear();
        return r;
    }

    private static void walk(File dir, ScanResult r, List<FileEntry> all, Set<String> skipDirNames, int maxFiles) {
        if (dir == null || !dir.isDirectory()) return;
        if (skipDirNames != null && skipDirNames.contains(dir.getName())) return;
        File[] kids = dir.listFiles();
        if (kids == null) { r.skippedUnreadable++; return; }
        for (File f : kids) {
            if (maxFiles > 0 && r.scannedFiles >= maxFiles) return;
            if (f.isDirectory()) { walk(f, r, all, skipDirNames, maxFiles); continue; }
            if (!f.isFile()) continue;
            long size = f.length();
            if (size <= 0) continue;
            r.scannedFiles++;
            String cat = category(f.getName());
            r.categoryBytes.merge(cat, size, Long::sum);
            FileEntry fe = new FileEntry(f.getPath(), size, f.lastModified());
            all.add(fe);
            if (cat.equals("Other")) r.otherFiles.add(fe);
        }
    }

    /**
     * Delete only files that are (a) in the given allow-list of paths AND (b) really
     * live under `root` (resolved, no ".." escape) — so a caller can never be tricked
     * into deleting something outside the scanned tree.
     */
    public static DeleteResult deletePaths(File root, List<String> paths) {
        DeleteResult res = new DeleteResult();
        String rootCanon;
        try { rootCanon = root.getCanonicalPath() + File.separator; } catch (Exception e) { res.errors.add("root path resolve failed"); return res; }
        for (String p : paths) {
            try {
                File f = new File(p);
                String canon = f.getCanonicalPath();
                if (!canon.startsWith(rootCanon)) { res.refused.add(p); continue; }
                if (f.isDirectory()) { res.refused.add(p); continue; }   // files only, never recurse-delete a folder
                if (f.delete()) res.deleted.add(p); else res.errors.add(p);
            } catch (Exception e) { res.errors.add(p); }
        }
        return res;
    }

    public static class DeleteResult {
        public final List<String> deleted = new ArrayList<>();
        public final List<String> refused = new ArrayList<>();
        public final List<String> errors = new ArrayList<>();
    }
}
