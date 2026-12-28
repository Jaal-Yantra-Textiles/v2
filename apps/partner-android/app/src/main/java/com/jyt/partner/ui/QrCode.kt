package com.jyt.partner.ui

import android.app.Activity
import android.content.Context
import android.content.ContextWrapper
import android.view.WindowManager
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.remember
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import io.nayuki.qrcodegen.QrCode

/**
 * PURE — the dark/light modules of a QR code for [text], row by row, or null
 * when it cannot be encoded. Medium error correction, like the website's.
 */
internal fun qrMatrix(text: String): List<BooleanArray>? = try {
    val qr = QrCode.encodeText(text, QrCode.Ecc.MEDIUM)
    List(qr.size) { y -> BooleanArray(qr.size) { x -> qr.getModule(x, y) } }
} catch (_: Exception) {
    null
}

/**
 * A scannable QR code. Black on white with a quiet border whatever the app
 * theme: scanners need that contrast. Encoded on the phone, so what it holds
 * (the two-step key) never goes to any image service.
 */
@Composable
fun QrCodeImage(text: String, label: String, modifier: Modifier = Modifier, size: Dp = 200.dp) {
    val matrix = remember(text) { qrMatrix(text) } ?: return
    Box(
        modifier
            .background(Color.White)
            .padding(12.dp)
            .semantics { contentDescription = label },
    ) {
        Canvas(Modifier.size(size)) {
            val n = matrix.size
            val cell = this.size.width / n
            for (y in 0 until n) {
                val row = matrix[y]
                for (x in 0 until n) {
                    if (row[x]) {
                        // A hair of overlap so no seams show between modules.
                        drawRect(Color.Black, Offset(x * cell, y * cell), Size(cell + 0.5f, cell + 0.5f))
                    }
                }
            }
        }
    }
}

private tailrec fun Context.findActivity(): Activity? = when (this) {
    is Activity -> this
    is ContextWrapper -> baseContext.findActivity()
    else -> null
}

/**
 * While [enabled], screenshots and screen recording show this window blank,
 * and so does the recent-apps preview (FLAG_SECURE). For the two-step key and
 * the recovery codes only, so the rest of the app can still be shared.
 */
@Composable
fun SecureWindow(enabled: Boolean) {
    val activity = LocalContext.current.findActivity() ?: return
    DisposableEffect(enabled, activity) {
        if (enabled) activity.window.addFlags(WindowManager.LayoutParams.FLAG_SECURE)
        onDispose {
            if (enabled) activity.window.clearFlags(WindowManager.LayoutParams.FLAG_SECURE)
        }
    }
}
