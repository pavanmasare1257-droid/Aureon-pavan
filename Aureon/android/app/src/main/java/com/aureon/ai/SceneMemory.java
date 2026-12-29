package com.aureon.ai;

import java.util.*;

/** Session-only visual memory (RAM). Object names only, never identities. */
final class SceneMemory {
    private final Map<String, Integer> present = new LinkedHashMap<>(); // name -> missed scans
    private final ArrayDeque<String> events = new ArrayDeque<>();
    private boolean primed = false;

    /** Returns what changed since the last scans, or "". */
    synchronized String update(List<String> names, long now) {
        List<String> in = new ArrayList<>(), out = new ArrayList<>();
        Set<String> seen = new LinkedHashSet<>();
        for (String n : names) if (!n.trim().isEmpty()) seen.add(n.trim().toLowerCase(Locale.ROOT));
        for (String n : seen) if (present.put(n, 0) == null && primed) in.add(n);
        for (Iterator<Map.Entry<String, Integer>> it = present.entrySet().iterator(); it.hasNext();) {
            Map.Entry<String, Integer> e = it.next();
            if (seen.contains(e.getKey())) continue;
            e.setValue(e.getValue() + 1);
            if (e.getValue() >= 2) { out.add(e.getKey()); it.remove(); } // 2 misses = really gone
        }
        primed = true;
        String msg = "";
        if (!in.isEmpty()) msg = "New: " + String.join(", ", in) + ". ";
        if (!out.isEmpty()) msg += "Gone: " + String.join(", ", out) + ".";
        if (!msg.isEmpty()) {
            events.addLast(new java.text.SimpleDateFormat("HH:mm:ss", Locale.US).format(new Date(now)) + " " + msg.trim());
            while (events.size() > 10) events.removeFirst();
        }
        return msg.trim();
    }
    synchronized String names() { return String.join(", ", present.keySet()); }
    synchronized String summary() {
        return "Objects recently seen: " + names() + ". Recent changes: " + String.join(" | ", events);
    }
    synchronized String timeline() { return events.isEmpty() ? "No changes yet." : String.join("\n", events); }
    synchronized void clear() { present.clear(); events.clear(); primed = false; }
}
