package ly.dandana.app;

import android.content.Context;
import android.net.Uri;
import android.os.Bundle;
import android.webkit.MimeTypeMap;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;

import androidx.activity.EdgeToEdge;

import com.getcapacitor.Bridge;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebViewClient;

import java.io.File;
import java.io.FileInputStream;
import java.io.FilterInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(DandanaAudioPlugin.class);
        registerPlugin(DandanaFilesPlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        bridge.setWebViewClient(new FileRangeClient(bridge));
    }

    /**
     * Serves byte ranges of the app's own files (the tag reader asks for the
     * end of a file, videos ask for ranges when you jump ahead). The WebView
     * itself skips to the start of the asked range in the stream it is given,
     * so the stream starts at byte 0, ends after the range, and reports that
     * length from available(); skip() moves the file position without reading.
     */
    static final class FileRangeClient extends BridgeWebViewClient {
        private final Context ctx;

        FileRangeClient(Bridge bridge) {
            super(bridge);
            ctx = bridge.getContext();
        }

        @Override
        public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
            Uri u = request.getUrl();
            String path = u.getPath();
            if (path != null && path.startsWith(Bridge.CAPACITOR_FILE_START)) {
                String range = null;
                for (Map.Entry<String, String> e : request.getRequestHeaders().entrySet()) {
                    if ("range".equalsIgnoreCase(e.getKey())) range = e.getValue();
                }
                if (range != null) {
                    WebResourceResponse r = serveRange(path.substring(Bridge.CAPACITOR_FILE_START.length()), range);
                    if (r != null) return r;
                }
            }
            return super.shouldInterceptRequest(view, request);
        }

        private boolean allowed(File f) {
            try {
                String p = f.getCanonicalPath();
                File ext = ctx.getExternalFilesDir(null);
                for (File base : new File[]{ctx.getFilesDir(), ctx.getCacheDir(), ext}) {
                    if (base != null && p.startsWith(base.getCanonicalPath() + "/")) return true;
                }
            } catch (IOException ignored) {
            }
            return false;
        }

        private WebResourceResponse serveRange(String filePath, String range) {
            File f = new File(filePath);
            if (!f.isFile() || !allowed(f)) return null;
            try {
                long total = f.length();
                String spec = range.trim().toLowerCase(Locale.ROOT);
                if (!spec.startsWith("bytes=")) return null;
                String[] parts = spec.substring(6).split(",")[0].split("-", -1);
                long start, end;
                if (parts[0].isEmpty()) { // last N bytes
                    long n = Long.parseLong(parts[1].trim());
                    start = Math.max(0, total - n);
                    end = total - 1;
                } else {
                    start = Long.parseLong(parts[0].trim());
                    end = parts.length > 1 && !parts[1].trim().isEmpty() ? Long.parseLong(parts[1].trim()) : total - 1;
                }
                end = Math.min(end, total - 1);
                if (start > end || start >= total) return null;
                long len = end - start + 1;
                InputStream body = new Limited(new FileInputStream(f), end + 1);
                Map<String, String> headers = new HashMap<>();
                headers.put("Accept-Ranges", "bytes");
                headers.put("Content-Range", "bytes " + start + "-" + end + "/" + total);
                headers.put("Content-Length", String.valueOf(len));
                headers.put("Cache-Control", "no-cache");
                headers.put("Access-Control-Allow-Origin", "*");
                String name = f.getName();
                int dot = name.lastIndexOf('.');
                String ext = dot >= 0 ? name.substring(dot + 1).toLowerCase(Locale.ROOT) : "";
                String mime = MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext);
                if (mime == null) mime = ext.equals("m4a") ? "audio/mp4" : "application/octet-stream";
                return new WebResourceResponse(mime, null, 206, "Partial Content", headers, body);
            } catch (Exception e) {
                return null;
            }
        }
    }

    /** A file stream that ends after `left` bytes (the end of the asked range). */
    static final class Limited extends FilterInputStream {
        private long left;

        Limited(InputStream in, long left) {
            super(in);
            this.left = left;
        }

        @Override
        public int read() throws IOException {
            if (left <= 0) return -1;
            int b = super.read();
            if (b >= 0) left--;
            return b;
        }

        @Override
        public int read(byte[] b, int off, int len) throws IOException {
            if (left <= 0) return -1;
            int n = super.read(b, off, (int) Math.min(len, left));
            if (n > 0) left -= n;
            return n;
        }

        @Override
        public long skip(long n) throws IOException {
            long k = super.skip(Math.min(Math.max(0, n), left));
            if (k > 0) left -= k;
            return k;
        }

        @Override
        public int available() {
            return (int) Math.min(Integer.MAX_VALUE, left);
        }
    }
}
