package com.aureon.ai;

import android.graphics.PointF;
import android.graphics.Rect;
import androidx.camera.core.ImageProxy;
import com.google.android.gms.tasks.Task;
import com.google.android.gms.tasks.Tasks;
import com.google.mlkit.vision.common.InputImage;
import com.google.mlkit.vision.face.*;
import com.google.mlkit.vision.objects.*;
import com.google.mlkit.vision.objects.defaults.ObjectDetectorOptions;
import java.util.*;

/** On-device real-time tracking. IDs are temporary and never identify anyone. */
final class LiveTracker {
    private final ObjectDetector objects = ObjectDetection.getClient(new ObjectDetectorOptions.Builder()
            .setDetectorMode(ObjectDetectorOptions.STREAM_MODE).enableMultipleObjects().build());
    private final FaceDetector faces = FaceDetection.getClient(new FaceDetectorOptions.Builder()
            .setClassificationMode(FaceDetectorOptions.CLASSIFICATION_MODE_ALL).enableTracking().build());
    private final Map<Integer, ArrayDeque<PointF>> trails = new HashMap<>();
    private final Map<Integer, float[]> sizes = new HashMap<>(); // {area, time}
    private long last = 0;
    private float fps = 0;

    @androidx.annotation.OptIn(markerClass = androidx.camera.core.ExperimentalGetImage.class)
    void process(ImageProxy proxy, HudView hud, boolean mirror) {
        if (proxy.getImage() == null) { proxy.close(); return; }
        int rot = proxy.getImageInfo().getRotationDegrees();
        float w = rot % 180 == 0 ? proxy.getWidth() : proxy.getHeight();
        float h = rot % 180 == 0 ? proxy.getHeight() : proxy.getWidth();
        InputImage in = InputImage.fromMediaImage(proxy.getImage(), rot);
        Task<List<DetectedObject>> o = objects.process(in);
        Task<List<Face>> f = faces.process(in);
        Tasks.whenAllComplete(o, f).addOnCompleteListener(done -> {
            proxy.close();
            long now = System.currentTimeMillis();
            if (last > 0) fps = fps * 0.9f + 100f / Math.max(1, now - last);
            last = now;
            List<HudView.Box> out = new ArrayList<>();
            List<List<PointF>> paths = new ArrayList<>();
            Set<Integer> seen = new HashSet<>();
            if (o.isSuccessful()) for (DetectedObject d : o.getResult()) {
                Integer id = d.getTrackingId();
                Rect r = d.getBoundingBox();
                if (id == null) continue;
                seen.add(id);
                float area = r.width() * r.height() / (w * h);
                float[] old = sizes.get(id);
                boolean near = old != null && area > 0.08f && area > old[0] * 1.35f;
                if (old == null || now - old[1] > 700 || near) sizes.put(id, new float[]{area, now});
                ArrayDeque<PointF> t = trails.computeIfAbsent(id, k -> new ArrayDeque<>());
                t.addLast(new PointF(r.exactCenterX() / w, r.exactCenterY() / h));
                if (t.size() > 15) t.removeFirst();
                paths.add(new ArrayList<>(t));
                out.add(box((near ? "Approaching #" : "#") + id, r, w, h));
            }
            if (f.isSuccessful()) for (Face d : f.getResult()) {
                Float smile = d.getSmilingProbability(), le = d.getLeftEyeOpenProbability(), re = d.getRightEyeOpenProbability();
                String s = "Face" + (d.getTrackingId() == null ? "" : " " + d.getTrackingId());
                s += Math.abs(d.getHeadEulerAngleY()) > 25 ? ", turned away" : ", facing camera";
                if (smile != null && smile > 0.7f) s += ", smiling";
                if (le != null && re != null && le < 0.3f && re < 0.3f) s += ", eyes closed";
                out.add(box(s, d.getBoundingBox(), w, h));
            }
            trails.keySet().retainAll(seen);
            sizes.keySet().retainAll(seen);
            hud.setLive(out, paths, (int) w, (int) h, mirror, fps);
        });
    }
    private static HudView.Box box(String s, Rect r, float w, float h) {
        return new HudView.Box(s, r.top / h, r.left / w, r.bottom / h, r.right / w);
    }
    void close() { objects.close(); faces.close(); }
}
