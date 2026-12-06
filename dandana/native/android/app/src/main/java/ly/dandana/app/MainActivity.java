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
import java.io.FilterInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.RandomAccessFile;
import java.nio.channels.Channels;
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
     * Serves byte ranges of the app's own files properly (Capacitor sends the
     * file from its start): the tag reader asks for the end of a file, and
     * videos ask for ranges when you jump ahead.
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
                RandomAccessFile raf = new RandomAccessFile(f, "r");
                raf.seek(start);
                InputStream body = new Limited(Channels.newInputStream(raf.getChannel()), len, raf);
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

    /** Reads at most `left` bytes, then closes the file. */
    static final class Limited extends FilterInputStream {
        private long left;
        private final RandomAccessFile raf;

        Limited(InputStream in, long left, RandomAccessFile raf) {
            super(in);
            this.left = left;
            this.raf = raf;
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
        public int available() throws IOException {
            return (int) Math.min(Integer.MAX_VALUE, left);
        }

        @Override
        public void close() throws IOException {
            super.close();
            raf.close();
        }
    }
}
