package cz.remio.android.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Button
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.Text
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.unit.dp
import cz.remio.android.Data
import cz.remio.android.MainViewModel
import cz.remio.android.R
import cz.remio.core.model.RepeatRule
import cz.remio.core.model.parseSmart
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonPrimitive

/** The quick entry of the design (Rychlé zadání): a sheet with the typed line, what remio recognised in it, the list and a few switches. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun QuickAddSheet(vm: MainViewModel, d: Data, defaultListId: String?, onDismiss: () -> Unit) {
    val ctx = LocalContext.current
    var text by remember { mutableStateOf("") }
    var chosen by remember { mutableStateOf(defaultListId) }
    val listId = chosen ?: d.lists.firstOrNull()?.id
    var flagged by remember { mutableStateOf(false) }
    var urgent by remember { mutableStateOf(false) }
    var listMenu by remember { mutableStateOf(false) }
    var attachHint by remember { mutableStateOf(false) }
    val focus = remember { FocusRequester() }
    val list = d.lists.find { it.id == listId }
    val parsed = parseSmart(text, d.today)
    val tabler = rememberTabler()
    LaunchedEffect(Unit) { focus.requestFocus() }

    fun submit() {
        val id = listId ?: return
        if (text.isBlank()) return
        val extra = buildMap {
            if (flagged) put("flagged", JsonPrimitive(true))
            if (urgent) put("urgent", JsonPrimitive(true))
        }
        vm.addSmart(id, text, extra)
        onDismiss()
    }

    ModalBottomSheet(
        onDismissRequest = onDismiss, sheetState = rememberModalBottomSheetState(skipPartiallyExpanded = true),
        containerColor = MaterialTheme.colorScheme.surfaceContainerLow, shape = RoundedCornerShape(topStart = 28.dp, topEnd = 28.dp),
    ) {
        Column(Modifier.imePadding().navigationBarsPadding().padding(bottom = 16.dp)) {
            BasicTextField(
                text, { text = it },
                Modifier.fillMaxWidth().padding(start = 24.dp, end = 24.dp, bottom = 12.dp).focusRequester(focus),
                textStyle = MaterialTheme.typography.titleLarge.copy(color = MaterialTheme.colorScheme.onSurface),
                cursorBrush = SolidColor(MaterialTheme.colorScheme.primary),
                keyboardOptions = KeyboardOptions(imeAction = ImeAction.Done), keyboardActions = KeyboardActions(onDone = { submit() }),
                decorationBox = { inner ->
                    Box { if (text.isEmpty()) Text(stringResource(R.string.quick_hint), style = MaterialTheme.typography.titleLarge, color = MaterialTheme.colorScheme.onSurfaceVariant); inner() }
                },
            )
            val rule = parsed.fields["repeat_rule"]?.let { RepeatRule.parse(it) }
            val any = parsed.fields.isNotEmpty() || parsed.tags.isNotEmpty()
            if (any) {
                SectionLabel(stringResource(R.string.recognized), height = 32.dp, bottom = 4.dp)
                FlowRow(Modifier.padding(horizontal = 16.dp).padding(bottom = 16.dp), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    parsed.fields["remind_date"]?.jsonPrimitive?.content?.let { InfoChip(ic.cal, dateLabel(ctx, it, d.today)) }
                    parsed.fields["remind_time"]?.jsonPrimitive?.content?.let { InfoChip(ic.clock, it) }
                    rule?.let { InfoChip(ic.repeat, repeatShort(ctx, it)) }
                    parsed.tags.forEach { name -> TagChip(name, d.tags.find { it.key == name.lowercase() && it.listId == listId }?.color) }
                    (parsed.fields["priority"] as? JsonPrimitive)?.content?.toIntOrNull()?.let { p ->
                        InfoChip(null, stringResource(listOf(R.string.none, R.string.priority_low, R.string.priority_medium, R.string.priority_high)[p.coerceIn(0, 3)]), marks = "!".repeat(p))
                    }
                }
            }
            Row(Modifier.padding(horizontal = 12.dp), verticalAlignment = Alignment.CenterVertically) {
                if (d.lists.isEmpty()) {
                    // a task lives in a list: with none yet, one tap makes the first
                    val firstName = stringResource(R.string.tasks)
                    androidx.compose.material3.OutlinedButton({ vm.createList(firstName, ListColors[0]) }, Modifier.height(32.dp), contentPadding = androidx.compose.foundation.layout.PaddingValues(horizontal = 12.dp)) {
                        Ic(ic.plus, size = 16.dp); Text(stringResource(R.string.quick_first_list, firstName), Modifier.padding(start = 8.dp), style = MaterialTheme.typography.labelLarge, maxLines = 1)
                    }
                } else Box {
                    Row(
                        Modifier.height(32.dp).clip(RoundedCornerShape(8.dp)).border(1.dp, MaterialTheme.colorScheme.outline, RoundedCornerShape(8.dp)).clickable { listMenu = true }.padding(horizontal = 12.dp),
                        horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Box(Modifier.size(12.dp).clip(CircleShape).background(parseColor(list?.color, MaterialTheme.colorScheme.primary)))
                        Text(list?.name.orEmpty(), style = MaterialTheme.typography.labelLarge, maxLines = 1)
                    }
                    DropdownMenu(listMenu, { listMenu = false }) {
                        d.lists.forEach { l -> DropdownMenuItem({ Text(l.name) }, { chosen = l.id; listMenu = false }, leadingIcon = { ListCircle(parseColor(l.color, MaterialTheme.colorScheme.primary), tabler?.get(l.icon), 28.dp, 16.dp) }) }
                    }
                }
                IconButton({ flagged = !flagged }) { Ic(ic.flag, tint = if (flagged) FlagColor else MaterialTheme.colorScheme.onSurfaceVariant) }
                IconButton({ urgent = !urgent }) { Ic(ic.alarm, tint = if (urgent) UrgentColor else MaterialTheme.colorScheme.onSurfaceVariant) }
                IconButton({ attachHint = true }) { Ic(ic.clip, tint = MaterialTheme.colorScheme.onSurfaceVariant) }
                Spacer(Modifier.weight(1f))
                Button({ submit() }, enabled = text.isNotBlank() && listId != null, modifier = Modifier.height(40.dp)) { Text(stringResource(R.string.add), style = MaterialTheme.typography.labelLarge) }
            }
            if (attachHint) Text(stringResource(R.string.attach_later), Modifier.padding(horizontal = 24.dp, vertical = 8.dp), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
        }
    }
}

/** A recognised part of the line: a soft chip with an icon, or the priority marks in front of its name. */
@Composable
fun InfoChip(icon: Int?, label: String, marks: String? = null) = Row(
    Modifier.height(32.dp).clip(RoundedCornerShape(8.dp)).background(MaterialTheme.colorScheme.secondaryContainer).padding(horizontal = 12.dp),
    horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically,
) {
    icon?.let { Ic(it, size = 16.dp, tint = MaterialTheme.colorScheme.onSurface) }
    marks?.let { Text(it, style = MaterialTheme.typography.labelLarge.copy(fontWeight = FontWeight.Bold), color = MaterialTheme.colorScheme.primary) }
    Text(label, style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.onSurface)
}

