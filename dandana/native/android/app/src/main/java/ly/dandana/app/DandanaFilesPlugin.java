package ly.dandana.app;

import android.content.ClipData;
import android.content.ClipboardManager;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.StatFs;
import android.util.Base64;
import android.util.Log;
import android.webkit.MimeTypeMap;

import androidx.annotation.Nullable;
import androidx.core.content.FileProvider;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.io.RandomAccessFile;
import java.net.HttpURLConnection;
import java.net.SocketTimeoutException;
import java.net.URL;
import java.net.URLDecoder;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.text.Normalizer;
import java.util.Iterator;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Files, downloads and network calls for the web app (same API as the iPhone app).
 * Roots: "documents" (songs; default), "caches", "library" (covers).
 */
@CapacitorPlugin(name = "DandanaFiles")
public class DandanaFilesPlugin extends Plugin {
    private static final String UA = "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Mobile Safari/537.36";
    private final ExecutorService io = Executors.newCachedThreadPool();
    private final Map<String, Job> jobs = new ConcurrentHashMap<>();
    private boolean launchTaken = false;

    private static final class Job {
        volatile boolean cancelled;
        volatile HttpURLConnection conn;
    }

    // ------------------------------------------------------------------ paths

    private File root(@Nullable String name) {
        Context c = getContext();
        if ("caches".equals(name)) return c.getCacheDir();
        if ("library".equals(name)) return mkdirs(new File(c.getFilesDir(), "library"));
        File ext = c.getExternalFilesDir(null);
        return ext != null ? ext : mkdirs(new File(c.getFilesDir(), "documents"));
    }

    private static File mkdirs(File f) {
        if (!f.exists()) f.mkdirs();
        return f;
    }

    @Nullable
    private File resolve(@Nullable String rel, @Nullable String root) {
        if (rel == null) return null;
        File u = root(root);
        for (String p : rel.split("/")) {
            if (p.isEmpty()) continue;
            if (p.equals("..")) return null;
            u = new File(u, p);
        }
        return u;
    }

    private static String nfc(String s) {
        return Normalizer.normalize(s, Normalizer.Form.NFC);
    }

    private String relative(File f, @Nullable String root) {
        String base, p;
        try {
            base = root(root).getCanonicalPath();
            p = f.getCanonicalPath();
        } catch (IOException e) {
            base = root(root).getAbsolutePath();
            p = f.getAbsolutePath();
        }
        base = nfc(base);
        p = nfc(p);
        if (p.startsWith(base + "/")) return p.substring(base.length() + 1);
        return p;
    }

    /** "a.mp3" → "a (2).mp3" when taken. */
    private static File unique(File f) {
        if (!f.exists()) return f;
        String name = f.getName();
        int dot = name.lastIndexOf('.');
        String base = dot > 0 ? name.substring(0, dot) : name;
        String ext = dot > 0 ? name.substring(dot) : "";
        for (int i = 2; i < 10000; i++) {
            File g = new File(f.getParentFile(), base + " (" + i + ")" + ext);
            if (!g.exists()) return g;
        }
        return new File(f.getParentFile(), base + " " + System.currentTimeMillis() + ext);
    }

    private static void ensureParent(File f) {
        File p = f.getParentFile();
        if (p != null && !p.exists()) p.mkdirs();
    }

    private static boolean deleteRecursive(File f) {
        if (f.isDirectory()) {
            File[] kids = f.listFiles();
            if (kids != null) for (File k : kids) deleteRecursive(k);
        }
        return f.delete();
    }

    private static void copy(File from, File to) throws IOException {
        try (InputStream in = new FileInputStream(from); OutputStream out = new FileOutputStream(to)) {
            byte[] buf = new byte[256 * 1024];
            int n;
            while ((n = in.read(buf)) > 0) out.write(buf, 0, n);
        }
    }

    private static String mimeOf(String name) {
        int dot = name.lastIndexOf('.');
        String ext = dot >= 0 ? name.substring(dot + 1).toLowerCase(Locale.ROOT) : "";
        String m = MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext);
        if (m == null && ext.equals("m4a")) m = "audio/mp4";
        if (m == null && ext.equals("json")) m = "application/json";
        return m != null ? m : "application/octet-stream";
    }

    // ------------------------------------------------------------------ JS API

    /** Keys that came inside the APK: {keys: "…"} with the text of builtin-keys.json, or {}. */
    @PluginMethod
    public void builtinKeys(PluginCall call) {
        io.execute(() -> {
            JSObject r = new JSObject();
            try {
                String s = ApkKeys.read(new File(getContext().getApplicationInfo().sourceDir));
                if (s != null) r.put("keys", s);
            } catch (Exception e) {
                Log.w("DANDANA", "no keys read from the app: " + e.getClass().getSimpleName());
            }
            call.resolve(r);
        });
    }

    @PluginMethod
    public void info(PluginCall call) {
        JSObject r = new JSObject();
        File docs = root(null);
        r.put("documents", docs.getAbsolutePath());
        r.put("caches", root("caches").getAbsolutePath());
        r.put("library", root("library").getAbsolutePath());
        long free = 0;
        try {
            free = new StatFs(docs.getAbsolutePath()).getAvailableBytes();
        } catch (Exception ignored) {
        }
        r.put("free", free);
        call.resolve(r);
    }

    /** Append (or start) a file from base64 chunks sent by the web app. */
    @PluginMethod
    public void write(PluginCall call) {
        File u = resolve(call.getString("path"), call.getString("root"));
        String b64 = call.getString("data");
        boolean append = call.getBoolean("append", false);
        if (u == null || b64 == null) {
            call.reject("bad path");
            return;
        }
        io.execute(() -> {
            try {
                byte[] data = Base64.decode(b64, Base64.DEFAULT);
                ensureParent(u);
                try (FileOutputStream out = new FileOutputStream(u, append && u.exists())) {
                    out.write(data);
                }
                JSObject r = new JSObject();
                r.put("size", u.length());
                r.put("path", u.getAbsolutePath());
                call.resolve(r);
            } catch (Exception e) {
                call.reject("write failed: " + e.getMessage());
            }
        });
    }

    /** Part of a file as base64 (offset, length). */
    @PluginMethod
    public void read(PluginCall call) {
        File u = resolve(call.getString("path"), call.getString("root"));
        if (u == null) {
            call.reject("bad path");
            return;
        }
        long offset = call.getLong("offset", 0L);
        Long lenObj = call.getLong("length");
        io.execute(() -> {
            try (RandomAccessFile f = new RandomAccessFile(u, "r")) {
                long total = f.length();
                long start = Math.max(0, Math.min(offset, total));
                long len = lenObj == null ? total - start : Math.max(0, Math.min(lenObj, total - start));
                byte[] buf = new byte[(int) len];
                f.seek(start);
                f.readFully(buf);
                JSObject r = new JSObject();
                r.put("data", Base64.encodeToString(buf, Base64.NO_WRAP));
                r.put("size", total);
                call.resolve(r);
            } catch (Exception e) {
                call.reject("read failed: " + e.getMessage());
            }
        });
    }

    @PluginMethod
    public void remove(PluginCall call) {
        String r = call.getString("root");
        JSArray arr = call.getArray("paths");
        String one = call.getString("path");
        io.execute(() -> {
            int removed = 0;
            try {
                List<String> paths = arr != null ? arr.toList() : new java.util.ArrayList<>();
                if (arr == null && one != null) paths.add(one);
                for (String p : paths) {
                    File u = resolve(p, r);
                    if (u != null && u.exists() && deleteRecursive(u)) removed++;
                }
            } catch (Exception ignored) {
            }
            JSObject res = new JSObject();
            res.put("removed", removed);
            call.resolve(res);
        });
    }

    /** Move/rename (or copy); returns the final relative path (made unique when taken). */
    @PluginMethod
    public void move(PluginCall call) {
        File from = resolve(call.getString("from"), call.getString("root"));
        String toRoot = call.getString("toRoot", call.getString("root"));
        File to0 = resolve(call.getString("to"), toRoot);
        boolean doCopy = call.getBoolean("copy", false);
        if (from == null || to0 == null) {
            call.reject("bad path");
            return;
        }
        io.execute(() -> {
            try {
                File to = to0;
                JSObject r = new JSObject();
                if (from.getCanonicalPath().equals(to.getCanonicalPath())) {
                    r.put("path", relative(to, toRoot));
                    r.put("absolute", to.getAbsolutePath());
                    r.put("size", to.length());
                    call.resolve(r);
                    return;
                }
                if (!from.exists()) {
                    call.reject("move failed: missing " + from.getName());
                    return;
                }
                ensureParent(to);
                to = unique(to);
                if (doCopy) {
                    copy(from, to);
                } else if (!from.renameTo(to)) {
                    // different storage (cache → songs): copy, then remove
                    copy(from, to);
                    from.delete();
                }
                r.put("path", relative(to, toRoot));
                r.put("absolute", to.getAbsolutePath());
                r.put("size", to.length());
                call.resolve(r);
            } catch (Exception e) {
                call.reject("move failed: " + e.getMessage());
            }
        });
    }

    @PluginMethod
    public void stat(PluginCall call) {
        File u = resolve(call.getString("path"), call.getString("root"));
        if (u == null) {
            call.reject("bad path");
            return;
        }
        JSObject r = new JSObject();
        r.put("exists", u.exists());
        r.put("dir", u.isDirectory());
        r.put("size", u.exists() ? u.length() : 0);
        r.put("mtime", (double) u.lastModified());
        r.put("absolute", u.getAbsolutePath());
        call.resolve(r);
    }

    @PluginMethod
    public void list(PluginCall call) {
        String r = call.getString("root");
        File u = resolve(call.getString("path", ""), r);
        boolean deep = call.getBoolean("recursive", false);
        if (u == null) {
            call.reject("bad path");
            return;
        }
        io.execute(() -> {
            JSArray out = new JSArray();
            walk(u, r, deep, out);
            JSObject res = new JSObject();
            res.put("entries", out);
            call.resolve(res);
        });
    }

    private void walk(File dir, String root, boolean deep, JSArray out) {
        File[] kids = dir.listFiles();
        if (kids == null) return;
        for (File f : kids) {
            if (f.getName().startsWith(".")) continue;
            JSObject e = new JSObject();
            e.put("name", nfc(f.getName()));
            e.put("path", relative(f, root));
            e.put("dir", f.isDirectory());
            e.put("size", f.isDirectory() ? 0 : f.length());
            e.put("mtime", (double) f.lastModified());
            out.put(e);
            if (deep && f.isDirectory()) walk(f, root, true, out);
        }
    }

    @PluginMethod
    public void mkdir(PluginCall call) {
        File u = resolve(call.getString("path"), call.getString("root"));
        if (u == null) {
            call.reject("bad path");
            return;
        }
        if (u.isDirectory() || u.mkdirs()) call.resolve();
        else call.reject("mkdir failed");
    }

    // ------------------------------------------------------------------ network

    /** Opens a connection, following redirects across http/https (up to 8). */
    private static HttpURLConnection open(String url, String method, @Nullable JSONObject headers, int timeoutMs, Job job) throws IOException {
        String cur = url;
        for (int hop = 0; hop < 8; hop++) {
            HttpURLConnection c = (HttpURLConnection) new URL(cur).openConnection();
            if (job != null) job.conn = c;
            c.setInstanceFollowRedirects(false);
            c.setRequestMethod(method);
            c.setConnectTimeout(Math.min(timeoutMs, 30000));
            c.setReadTimeout(timeoutMs);
            c.setRequestProperty("User-Agent", UA);
            if (headers != null) {
                Iterator<String> keys = headers.keys();
                while (keys.hasNext()) {
                    String k = keys.next();
                    Object v = headers.opt(k);
                    if (v instanceof String) c.setRequestProperty(k, (String) v);
                }
            }
            int code = c.getResponseCode();
            if (code >= 300 && code < 400 && c.getHeaderField("Location") != null && !"POST".equals(method)) {
                cur = new URL(new URL(cur), c.getHeaderField("Location")).toString();
                c.disconnect();
                continue;
            }
            return c;
        }
        throw new IOException("too many redirects");
    }

    /** Download a URL straight into a file. Progress arrives as "progress" events. */
    @PluginMethod
    public void download(PluginCall call) {
        String url = call.getString("url");
        String root = call.getString("root");
        File dest0 = resolve(call.getString("path"), root);
        if (url == null || dest0 == null) {
            call.reject("bad url or path");
            return;
        }
        String id = call.getString("id", String.valueOf(System.nanoTime()));
        JSObject headers = call.getObject("headers");
        Job job = new Job();
        jobs.put(id, job);
        io.execute(() -> {
            File tmp = null;
            try {
                HttpURLConnection c = open(url, "GET", headers, 45000, job);
                int status = c.getResponseCode();
                if (status >= 400) {
                    c.disconnect();
                    call.reject("HTTP " + status, "http");
                    return;
                }
                long total = c.getContentLengthLong();
                if (total <= 0) {
                    String est = c.getHeaderField("Estimated-Content-Length");
                    try { total = est != null ? Long.parseLong(est.trim()) : 0; } catch (NumberFormatException ignored) { total = 0; }
                }
                ensureParent(dest0);
                tmp = new File(dest0.getParentFile(), ".dl-" + id.replaceAll("[^A-Za-z0-9_-]", "") + ".part");
                long got = 0, lastReport = 0, started = System.currentTimeMillis();
                try (InputStream in = c.getInputStream(); OutputStream out = new FileOutputStream(tmp)) {
                    byte[] buf = new byte[256 * 1024];
                    int n;
                    while ((n = in.read(buf)) > 0) {
                        if (job.cancelled) throw new InterruptedException("cancelled");
                        out.write(buf, 0, n);
                        got += n;
                        long now = System.currentTimeMillis();
                        if (now - lastReport > 400) {
                            lastReport = now;
                            JSObject p = new JSObject();
                            p.put("id", id);
                            p.put("got", got);
                            p.put("total", total);
                            notifyListeners("progress", p);
                        }
                        if (now - started > 3600_000) throw new SocketTimeoutException("resource timeout");
                    }
                }
                if (got < 2048) {
                    tmp.delete();
                    call.reject("empty file", "fetch.empty");
                    return;
                }
                File dest = unique(dest0);
                if (!tmp.renameTo(dest)) {
                    copy(tmp, dest);
                    tmp.delete();
                }
                String type = c.getContentType();
                if (type != null && type.contains(";")) type = type.substring(0, type.indexOf(';')).trim();
                JSObject r = new JSObject();
                r.put("path", relative(dest, root));
                r.put("absolute", dest.getAbsolutePath());
                r.put("size", dest.length());
                r.put("mime", type == null ? "" : type);
                r.put("filename", filenameFromDisposition(c.getHeaderField("Content-Disposition")));
                r.put("status", status);
                call.resolve(r);
            } catch (InterruptedException e) {
                if (tmp != null) tmp.delete();
                call.reject("cancelled", "abort");
            } catch (SocketTimeoutException e) {
                if (tmp != null) tmp.delete();
                call.reject("stalled", "stall");
            } catch (Exception e) {
                if (tmp != null) tmp.delete();
                if (job.cancelled) call.reject("cancelled", "abort");
                else call.reject(String.valueOf(e.getMessage()), "network");
            } finally {
                jobs.remove(id);
            }
        });
    }

    @PluginMethod
    public void cancel(PluginCall call) {
        String id = call.getString("id");
        Job j = id == null ? null : jobs.get(id);
        if (j != null) {
            j.cancelled = true;
            HttpURLConnection c = j.conn;
            if (c != null) io.execute(c::disconnect);
        }
        JSObject r = new JSObject();
        r.put("cancelled", j != null ? 1 : 0);
        call.resolve(r);
    }

    /** Plain HTTP call (JSON APIs) without the web view's cross-site restrictions. */
    @PluginMethod
    public void request(PluginCall call) {
        String url = call.getString("url");
        if (url == null) {
            call.reject("bad url");
            return;
        }
        String method = call.getString("method", "GET");
        Double timeout = call.getDouble("timeout");
        JSObject headers = call.getObject("headers");
        String body = call.getString("body");
        io.execute(() -> {
            try {
                int ms = timeout == null ? 30000 : timeout.intValue();
                HttpURLConnection c;
                if (body != null && !"GET".equals(method)) {
                    c = (HttpURLConnection) new URL(url).openConnection();
                    c.setRequestMethod(method);
                    c.setConnectTimeout(Math.min(ms, 30000));
                    c.setReadTimeout(ms);
                    c.setRequestProperty("User-Agent", UA);
                    if (headers != null) {
                        Iterator<String> keys = headers.keys();
                        while (keys.hasNext()) {
                            String k = keys.next();
                            Object v = headers.opt(k);
                            if (v instanceof String) c.setRequestProperty(k, (String) v);
                        }
                    }
                    c.setDoOutput(true);
                    try (OutputStream out = c.getOutputStream()) {
                        out.write(body.getBytes(StandardCharsets.UTF_8));
                    }
                } else {
                    c = open(url, method, headers, ms, null);
                }
                int status = c.getResponseCode();
                InputStream in = status >= 400 ? c.getErrorStream() : c.getInputStream();
                String text = "";
                if (in != null) {
                    ByteArrayOutputStream buf = new ByteArrayOutputStream();
                    byte[] b = new byte[64 * 1024];
                    int n;
                    while ((n = in.read(b)) > 0) buf.write(b, 0, n);
                    in.close();
                    text = buf.toString("UTF-8");
                }
                JSObject hs = new JSObject();
                for (Map.Entry<String, List<String>> e : c.getHeaderFields().entrySet()) {
                    if (e.getKey() == null) continue;
                    hs.put(e.getKey().toLowerCase(Locale.ROOT), String.join(", ", e.getValue()));
                }
                JSObject r = new JSObject();
                r.put("status", status);
                r.put("headers", hs);
                r.put("body", text);
                r.put("url", c.getURL().toString());
                c.disconnect();
                call.resolve(r);
            } catch (Exception e) {
                call.reject(String.valueOf(e.getMessage()), "network");
            }
        });
    }

    static String filenameFromDisposition(@Nullable String cd) {
        if (cd == null) return "";
        for (String part : cd.split(";")) {
            String p = part.trim();
            if (p.toLowerCase(Locale.ROOT).startsWith("filename*=")) {
                String v = p.substring("filename*=".length());
                int i = v.indexOf("''");
                if (i >= 0) v = v.substring(i + 2);
                try { return URLDecoder.decode(v, "UTF-8"); } catch (Exception e) { return v; }
            }
        }
        for (String part : cd.split(";")) {
            String p = part.trim();
            if (p.toLowerCase(Locale.ROOT).startsWith("filename=")) {
                return p.substring("filename=".length()).replace("\"", "");
            }
        }
        return "";
    }

    // ------------------------------------------------------------------ sharing, links, misc

    /** Android share sheet for a file (WhatsApp, Drive, Files…). */
    @PluginMethod
    public void share(PluginCall call) {
        File u = resolve(call.getString("path"), call.getString("root"));
        if (u == null || !u.exists()) {
            call.reject("bad path");
            return;
        }
        getActivity().runOnUiThread(() -> {
            try {
                Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", u);
                Intent send = new Intent(Intent.ACTION_SEND)
                    .setType(mimeOf(u.getName()))
                    .putExtra(Intent.EXTRA_STREAM, uri)
                    .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                send.setClipData(ClipData.newRawUri(u.getName(), uri));
                getActivity().startActivity(Intent.createChooser(send, null));
                JSObject r = new JSObject();
                r.put("shared", true);
                call.resolve(r);
            } catch (Exception e) {
                call.reject("share failed: " + e.getMessage());
            }
        });
    }

    /** What the app was opened with: dandana://… or a link shared from YouTube. */
    @Nullable
    static String linkFrom(@Nullable Intent i) {
        if (i == null) return null;
        if (i.getBooleanExtra("dandanaSelftest", false)) return "dandana://selftest";
        if (Intent.ACTION_VIEW.equals(i.getAction()) && i.getData() != null) return i.getData().toString();
        if (Intent.ACTION_SEND.equals(i.getAction())) {
            String text = i.getStringExtra(Intent.EXTRA_TEXT);
            if (text == null) return null;
            Matcher m = Pattern.compile("https?://\\S+").matcher(text);
            if (!m.find()) return null;
            try {
                return "dandana://add?url=" + URLEncoder.encode(m.group(), "UTF-8");
            } catch (Exception e) {
                return null;
            }
        }
        return null;
    }

    @PluginMethod
    public void takeOpenUrl(PluginCall call) {
        String u = null;
        if (!launchTaken && getActivity() != null) u = linkFrom(getActivity().getIntent());
        launchTaken = true;
        JSObject r = new JSObject();
        r.put("url", u == null ? JSONObject.NULL : u);
        call.resolve(r);
    }

    @Override
    protected void handleOnNewIntent(Intent intent) {
        String u = linkFrom(intent);
        if (u == null) return;
        JSObject d = new JSObject();
        d.put("url", u);
        notifyListeners("openUrl", d, true);
    }

    /** A line in the system log (the self-test's results, read by the build machine). */
    @PluginMethod
    public void nativeLog(PluginCall call) {
        Log.i("DANDANA", call.getString("message", ""));
        call.resolve();
    }

    /** The clipboard's text (the web view may not read it itself). */
    @PluginMethod
    public void clipboard(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            String text = "";
            try {
                ClipboardManager cm = (ClipboardManager) getContext().getSystemService(Context.CLIPBOARD_SERVICE);
                if (cm != null && cm.hasPrimaryClip() && cm.getPrimaryClip() != null && cm.getPrimaryClip().getItemCount() > 0) {
                    CharSequence t = cm.getPrimaryClip().getItemAt(0).coerceToText(getContext());
                    if (t != null) text = t.toString();
                }
            } catch (Exception ignored) {
            }
            JSObject r = new JSObject();
            r.put("text", text);
            call.resolve(r);
        });
    }
}
