package ly.dandana.app;

import java.io.File;
import java.io.IOException;
import java.io.RandomAccessFile;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;

/**
 * API keys that came inside the APK. Whoever hands the app out can put them in
 * after signing: one more ID-value pair in the APK Signing Block, a place the
 * v2/v3 signatures leave free (Android skips pairs it doesn't know). The value
 * is the text of builtin-keys.json.
 */
final class ApkKeys {
    private static final int ID = 0x444E4B31; // "DNK1"
    private static final int EOCD = 0x06054b50, EOCD_SIZE = 22;
    private static final long MAGIC_LO = 0x20676953204b5041L, MAGIC_HI = 0x3234206b636f6c42L; // "APK Sig Block 42"
    private static final int MAX = 16 * 1024;

    private ApkKeys() {}

    /** The text, or null when there is none. */
    static String read(File apk) throws IOException {
        try (RandomAccessFile f = new RandomAccessFile(apk, "r")) {
            long dir = centralDirectory(f);
            if (dir < 32) return null;
            ByteBuffer foot = at(f, dir - 24, 24); // size of the block, then its magic
            long size = foot.getLong();
            if (foot.getLong() != MAGIC_LO || foot.getLong() != MAGIC_HI) return null;
            if (size < 24 || size > dir - 8) return null;
            long pos = dir - size, end = dir - 24;
            while (pos + 12 <= end) {
                ByteBuffer head = at(f, pos, 12);
                long len = head.getLong();
                if (len < 4 || len > end - pos - 8) return null;
                if (head.getInt() == ID) {
                    if (len - 4 > MAX) return null;
                    return new String(at(f, pos + 12, (int) (len - 4)).array(), StandardCharsets.UTF_8);
                }
                pos += 8 + len;
            }
            return null;
        }
    }

    /** Where the zip's list of files starts, or -1. */
    private static long centralDirectory(RandomAccessFile f) throws IOException {
        long n = f.length();
        if (n < EOCD_SIZE) return -1;
        int tail = (int) Math.min(n, EOCD_SIZE + 0xffff);
        ByteBuffer b = at(f, n - tail, tail);
        for (int i = tail - EOCD_SIZE; i >= 0; i--) {
            if (b.getInt(i) == EOCD && (b.getShort(i + 20) & 0xffff) == tail - EOCD_SIZE - i) return b.getInt(i + 16) & 0xffffffffL;
        }
        return -1;
    }

    private static ByteBuffer at(RandomAccessFile f, long pos, int n) throws IOException {
        byte[] b = new byte[n];
        f.seek(pos);
        f.readFully(b);
        return ByteBuffer.wrap(b).order(ByteOrder.LITTLE_ENDIAN);
    }
}
