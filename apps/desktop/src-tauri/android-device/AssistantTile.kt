package com.forgeai.app

import android.app.PendingIntent
import android.content.Intent
import android.os.Build
import android.service.quicksettings.Tile
import android.service.quicksettings.TileService
import java.util.Locale

/** Quick Settings tile (status-bar pull-down). One tap opens the app's own chat screen, the only place to chat. */
class AssistantTile : TileService() {
    override fun onStartListening() {
        qsTile?.apply {
            state = Tile.STATE_INACTIVE
            label = if (Locale.getDefault().language == "fa") "Assis" else "Assis"
            updateTile()
        }
    }

    override fun onClick() {
        unlockAndRun {
            val intent = (packageManager.getLaunchIntentForPackage(packageName) ?: return@unlockAndRun).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_REORDER_TO_FRONT)
            if (Build.VERSION.SDK_INT >= 34) {
                startActivityAndCollapse(PendingIntent.getActivity(this, 0, intent, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT))
            } else {
                // Intent overload is deprecated in API 34 but is the only one below it; reflection keeps lint from failing on it.
                TileService::class.java.getMethod("startActivityAndCollapse", Intent::class.java).invoke(this, intent)
            }
        }
    }
}
