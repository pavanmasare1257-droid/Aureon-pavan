package com.aureon.ai;

import android.Manifest;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.ImageFormat;
import android.graphics.Matrix;
import android.graphics.Rect;
import android.graphics.YuvImage;
import android.util.Base64;
import android.util.Log;
import androidx.annotation.NonNull;
import androidx.camera.core.CameraSelector;
import androidx.camera.core.ImageCapture;
import androidx.camera.core.ImageCaptureException;
import androidx.camera.core.ImageProxy;
import androidx.camera.lifecycle.ProcessCameraProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import com.google.common.util.concurrent.ListenableFuture;
import java.io.ByteArrayOutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.concurrent.ExecutionException;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * "Samne kya hai bata do" — ON-DEMAND only. One tap/voice-command = one photo = one
 * description, spoken back through the app's normal TTS/response flow. Nothing is
 * recorded or streamed continuously, nothing is saved to disk, and the photo is thrown
 * away as soon as the backend has described it (see backend/vision/router.js — the image
 * only ever lives in that one request's memory).
 *
 * Backend URL + Firebase ID token come from the same place the rest of the app already
 * gets them (see MainActivity/AureonActionsPlugin pattern) — pass them in on each call so
 * this plugin doesn't need its own copy of auth logic.
 */
@CapacitorPlugin(
    name = "AureonVision",
    permissions = { @Permission(strings = { Manifest.permission.CAMERA }, alias = "camera") }
)
public class AureonVisionPlugin extends Plugin {

    private static final String TAG = "AureonVision";
    private static final int MAX_DIM = 1024;      // downscale before upload: smaller upload, cheaper/faster Gemini call
    private static final int JPEG_QUALITY = 70;
    private final ExecutorService cameraExecutor = Executors.newSingleThreadExecutor();

    @PluginMethod
    public void describeScene(PluginCall call) {
        if (getPermissionState("camera") != com.getcapacitor.PermissionState.GRANTED) {
            requestPermissionForAlias("camera", call, "cameraPermCallback");
            return;
        }
        captureAndSend(call);
    }

    @PermissionCallback
    private void cameraPermCallback(PluginCall call) {
        if (getPermissionState("camera") == com.getcapacitor.PermissionState.GRANTED) captureAndSend(call);
        else call.reject("Camera permission nahi mili — 'samne kya hai' feature ke liye zaroori hai");
    }

    private void captureAndSend(PluginCall call) {
        String backend = call.getString("backend");
        String idToken = call.getString("idToken");
        if (backend == null || idToken == null) { call.reject("backend aur idToken zaroori hain"); return; }

        ImageCapture imageCapture = new ImageCapture.Builder()
            .setCaptureMode(ImageCapture.CAPTURE_MODE_MINIMIZE_LATENCY)
            .build();

        ListenableFuture<ProcessCameraProvider> future = ProcessCameraProvider.getInstance(getContext());
        future.addListener(() -> {
            try {
                ProcessCameraProvider provider = future.get();
                provider.unbindAll();
                provider.bindToLifecycle(getActivity(), CameraSelector.DEFAULT_BACK_CAMERA, imageCapture);
            } catch (ExecutionException | InterruptedException e) {
                call.reject("camera bind fail hua: " + e.getMessage());
                return;
            }

            imageCapture.takePicture(cameraExecutor, new ImageCapture.OnImageCapturedCallback() {
                @Override
                public void onCaptureSuccess(@NonNull ImageProxy image) {
                    try {
                        byte[] jpeg = toResizedJpeg(image);
                        image.close();
                        uploadAndDescribe(jpeg, backend, idToken, call);
                    } catch (Exception e) {
                        image.close();
                        call.reject("image process fail hui: " + e.getMessage());
                    } finally {
                        try { future.get().unbindAll(); } catch (Exception ignored) { }
                    }
                }

                @Override
                public void onError(@NonNull ImageCaptureException exception) {
                    try { future.get().unbindAll(); } catch (Exception ignored) { }
                    call.reject("photo capture fail hui: " + exception.getMessage());
                }
            });
        }, androidx.core.content.ContextCompat.getMainExecutor(getContext()));
    }

    /** YUV_420_888 (typical ImageCapture output) -> JPEG, downscaled to MAX_DIM on the long side. */
    private byte[] toResizedJpeg(ImageProxy image) throws Exception {
        ImageProxy.PlaneProxy[] planes = image.getPlanes();
        ImageProxy.PlaneProxy y = planes[0], u = planes[1], v = planes[2];
        int ySize = y.getBuffer().remaining(), uSize = u.getBuffer().remaining(), vSize = v.getBuffer().remaining();
        byte[] nv21 = new byte[ySize + uSize + vSize];
        y.getBuffer().get(nv21, 0, ySize);
        v.getBuffer().get(nv21, ySize, vSize);
        u.getBuffer().get(nv21, ySize + vSize, uSize);

        YuvImage yuv = new YuvImage(nv21, ImageFormat.NV21, image.getWidth(), image.getHeight(), null);
        ByteArrayOutputStream raw = new ByteArrayOutputStream();
        yuv.compressToJpeg(new Rect(0, 0, image.getWidth(), image.getHeight()), 90, raw);
        byte[] rawJpeg = raw.toByteArray();

        Bitmap bmp = BitmapFactory.decodeByteArray(rawJpeg, 0, rawJpeg.length);
        int rotation = image.getImageInfo().getRotationDegrees();
        if (rotation != 0) {
            Matrix m = new Matrix(); m.postRotate(rotation);
            bmp = Bitmap.createBitmap(bmp, 0, 0, bmp.getWidth(), bmp.getHeight(), m, true);
        }
        int w = bmp.getWidth(), h = bmp.getHeight();
        float scale = Math.min(1f, MAX_DIM / (float) Math.max(w, h));
        if (scale < 1f) bmp = Bitmap.createScaledBitmap(bmp, Math.round(w * scale), Math.round(h * scale), true);

        ByteArrayOutputStream out = new ByteArrayOutputStream();
        bmp.compress(Bitmap.CompressFormat.JPEG, JPEG_QUALITY, out);
        return out.toByteArray();
    }

    private void uploadAndDescribe(byte[] jpeg, String backend, String idToken, PluginCall call) {
        try {
            String b64 = Base64.encodeToString(jpeg, Base64.NO_WRAP);
            String payload = "{\"imageBase64\":\"" + b64 + "\",\"mimeType\":\"image/jpeg\"}";
            URL url = new URL(backend.replaceAll("/+$", "") + "/api/vision/describe");
            HttpURLConnection c = (HttpURLConnection) url.openConnection();
            c.setRequestMethod("POST");
            c.setDoOutput(true);
            c.setConnectTimeout(10000);
            c.setReadTimeout(20000);
            c.setRequestProperty("Content-Type", "application/json");
            c.setRequestProperty("Authorization", "Bearer " + idToken);
            c.getOutputStream().write(payload.getBytes("UTF-8"));
            int code = c.getResponseCode();
            java.io.InputStream is = code >= 400 ? c.getErrorStream() : c.getInputStream();
            StringBuilder sb = new StringBuilder();
            if (is != null) {
                java.io.BufferedReader br = new java.io.BufferedReader(new java.io.InputStreamReader(is, "UTF-8"));
                String line; while ((line = br.readLine()) != null) sb.append(line);
                br.close();
            }
            c.disconnect();
            if (code != 200) { call.reject("server error " + code + ": " + sb); return; }
            org.json.JSONObject j = new org.json.JSONObject(sb.toString());
            JSObject out = new JSObject();
            out.put("description", j.optString("description", ""));
            call.resolve(out);
        } catch (Exception e) {
            Log.e(TAG, "upload fail", e);
            call.reject("backend call fail hui: " + e.getMessage());
        }
    }
}
