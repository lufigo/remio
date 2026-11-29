package cz.remio.android

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import cz.remio.android.ui.RemioApp
import cz.remio.android.ui.RemioTheme
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import dagger.hilt.android.AndroidEntryPoint

@AndroidEntryPoint
class MainActivity : ComponentActivity() {
    @javax.inject.Inject lateinit var settings: cz.remio.android.auth.SettingsStore

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        setContent {
            val dynamic by settings.dynamicColors.collectAsStateWithLifecycle()
            val mode by settings.theme.collectAsStateWithLifecycle()
            RemioTheme(dynamic, mode) {
                // without a Surface the text keeps the default black, unreadable on the dark background
                Surface(Modifier.fillMaxSize(), color = MaterialTheme.colorScheme.background) { RemioApp() }
            }
        }
    }
}
