package com.forgeai.app

import android.annotation.SuppressLint
import android.app.PendingIntent
import android.content.Intent
import android.os.Build
import android.service.quicksettings.Tile
import android.service.quicksettings.TileService
import java.util.Locale

/** Quick Settings tile (status-bar pull-down). One tap opens the assistant overlay above whatever app is in front. */
class AssistantTile : TileService() {
    override fun onStartListening() {
        qsTile?.apply {
            state = Tile.STATE_INACTIVE
            label = if (Locale.getDefault().language == "fa") "دستیار فورج" else "ForgeAI"
            updateTile()
        }
    }

    @SuppressLint("Deprecated") // Intent overload is the only option below API 34.
    @Suppress("DEPRECATION")
    override fun onClick() {
        unlockAndRun {
            val intent = Intent(this, OverlayActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP)
            if (Build.VERSION.SDK_INT >= 34) {
                startActivityAndCollapse(PendingIntent.getActivity(this, 0, intent, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT))
            } else {
                startActivityAndCollapse(intent)
            }
        }
    }
}
