package cz.remio.android.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.grid.GridCells
import androidx.compose.foundation.lazy.grid.LazyVerticalGrid
import androidx.compose.foundation.lazy.grid.items
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import cz.remio.android.R

/** Filterable choice from every Tabler icon (design: Ikona seznamu), by name and search tags. */
@Composable
fun IconPickerDialog(current: String?, color: androidx.compose.ui.graphics.Color, onDismiss: () -> Unit, onPick: (String?) -> Unit) {
    val index = rememberTabler()
    var query by remember { mutableStateOf("") }
    val shown = remember(index, query) { index?.search(query).orEmpty() }
    AlertDialog(
        onDismissRequest = onDismiss, title = { Text(stringResource(R.string.icon)) },
        text = {
            Column {
                OutlinedTextField(query, { query = it }, Modifier.fillMaxWidth(), singleLine = true, placeholder = { Text(stringResource(R.string.icon_search)) })
                LazyVerticalGrid(GridCells.Adaptive(52.dp), Modifier.fillMaxWidth().height(280.dp).padding(top = 12.dp)) {
                    items(shown, key = { it.name }) { icon ->
                        Box(
                            Modifier.padding(4.dp).size(44.dp).clip(RoundedCornerShape(12.dp)).background(if (icon.name == current) color else MaterialTheme.colorScheme.surfaceContainerHigh)
                                .then(if (icon.name == current) Modifier.border(2.dp, MaterialTheme.colorScheme.primary, RoundedCornerShape(12.dp)) else Modifier)
                                .clickable { onPick(icon.name) },
                            Alignment.Center,
                        ) { TablerIcon(icon, tint = if (icon.name == current) androidx.compose.ui.graphics.Color.White else MaterialTheme.colorScheme.onSurface, size = 24.dp) }
                    }
                }
            }
        },
        confirmButton = { TextButton({ onPick(null) }) { Text(stringResource(R.string.icon_default)) } },
        dismissButton = { TextButton(onDismiss) { Text(stringResource(R.string.cancel)) } },
    )
}
