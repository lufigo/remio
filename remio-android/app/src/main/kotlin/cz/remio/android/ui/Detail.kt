package cz.remio.android.ui

import androidx.activity.compose.rememberLauncherForActivityResult
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.DatePicker
import androidx.compose.material3.DatePickerDialog
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Switch
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TimePicker
import androidx.compose.material3.rememberDatePickerState
import androidx.compose.material3.rememberTimePickerState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import cz.remio.android.MainViewModel
import cz.remio.android.R
import kotlinx.serialization.json.JsonPrimitive
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneOffset

/** A borderless text that is saved when it loses focus, so one edit is one change in the queue. */
@Composable
private fun PlainField(value: String, placeholder: String, style: androidx.compose.ui.text.TextStyle, color: androidx.compose.ui.graphics.Color, modifier: Modifier, singleLine: Boolean, onCommit: (String) -> Unit) {
    var text by remember(value) { mutableStateOf(value) }
    BasicTextField(
        text, { text = it }, modifier.fillMaxWidth().onFocusChanged { if (!it.isFocused && text != value) onCommit(text) },
        textStyle = style.copy(color = color), cursorBrush = SolidColor(MaterialTheme.colorScheme.primary), singleLine = singleLine,
        decorationBox = { inner -> Box { if (text.isEmpty()) Text(placeholder, style = style, color = MaterialTheme.colorScheme.onSurfaceVariant); inner() } },
    )
}

@OptIn(ExperimentalMaterial3Api::class, ExperimentalLayoutApi::class)
@Composable
fun DetailScreen(vm: MainViewModel, taskId: String, onBack: () -> Unit, notify: (String, () -> Unit) -> Unit, showBack: Boolean = true) {
    val data by vm.data.collectAsStateWithLifecycle()
    val names by vm.memberNames.collectAsStateWithLifecycle()
    val ctx = LocalContext.current
    val d = data ?: return
    val t = d.tasks.find { it.id == taskId }
    if (t == null) { onBack(); return } // deleted on another device
    val list = d.lists.find { it.id == t.listId }
    val subtasks = d.tasks.filter { it.parentId == t.id }.sortedBy { it.position }
    val people = names[t.listId].orEmpty()
    var datePicker by remember { mutableStateOf(false) }
    var timePicker by remember { mutableStateOf(false) }
    var newSub by remember { mutableStateOf("") }
    var assignPicker by remember { mutableStateOf(false) }
    var repeatDialog by remember { mutableStateOf(false) }
    var earlyDialog by remember { mutableStateOf(false) }
    var priorityDialog by remember { mutableStateOf(false) }
    var tagDialog by remember { mutableStateOf(false) }
    val taskDeleted = stringResource(R.string.task_deleted)
    val tabler = rememberTabler()
    val pick = rememberLauncherForActivityResult(ActivityResultContracts.OpenDocument()) { uri -> uri?.let { vm.addAttachment(t, it) } }
    val priorities = listOf(R.string.none, R.string.priority_low, R.string.priority_medium, R.string.priority_high)

    Column(Modifier.fillMaxSize().statusBarsPadding().navigationBarsPadding().imePadding()) {
        // .bar: close, title, Hotovo
        Row(Modifier.fillMaxWidth().height(64.dp).padding(horizontal = 4.dp), verticalAlignment = Alignment.CenterVertically) {
            IconButton(onBack) { Ic(ic.x, tint = MaterialTheme.colorScheme.onSurfaceVariant, description = stringResource(R.string.back)) }
            Text(stringResource(R.string.details), Modifier.weight(1f).padding(start = 4.dp), style = MaterialTheme.typography.titleLarge)
            TextButton(onBack) { Text(stringResource(R.string.finish), style = MaterialTheme.typography.labelLarge) }
        }
        Column(Modifier.weight(1f).verticalScroll(rememberScrollState())) {
            PlainField(t.title, stringResource(R.string.title), MaterialTheme.typography.headlineMedium, MaterialTheme.colorScheme.onSurface, Modifier.padding(start = 24.dp, end = 24.dp, top = 8.dp, bottom = 4.dp), false) {
                if (it.isNotBlank()) vm.setFields(t, mapOf("title" to JsonPrimitive(it.trim())))
            }
            PlainField(t.notes, stringResource(R.string.notes), MaterialTheme.typography.bodyMedium, MaterialTheme.colorScheme.onSurfaceVariant, Modifier.padding(start = 24.dp, end = 24.dp, bottom = 16.dp), false) {
                vm.setFields(t, mapOf("notes" to JsonPrimitive(it)))
            }

            SectionLabel(stringResource(R.string.date_and_time), height = 32.dp, bottom = 4.dp)
            Grp {
                Fr(ic.cal, stringResource(R.string.date), t.remindDate?.let(::longDate), onClick = { datePicker = true }) {
                    Switch(t.remindDate != null, { on -> if (on) vm.setDate(t, d.today) else vm.setDate(t, null) })
                }
                GrpDivider()
                Fr(ic.clock, stringResource(R.string.time), t.remindTime, onClick = if (t.remindDate != null) ({ timePicker = true }) else null) {
                    Switch(t.remindTime != null, { on -> if (on) vm.setTime(t, vm.settings.allDayTime.value) else vm.setTime(t, null) }, enabled = t.remindDate != null)
                }
                GrpDivider()
                Fr(ic.alarm, stringResource(R.string.urgent_alarm)) { Switch(t.urgent, { vm.setFields(t, mapOf("urgent" to JsonPrimitive(it))) }) }
            }
            Note(stringResource(R.string.urgent_note))

            Grp {
                Fr(ic.repeat, stringResource(R.string.repeats), onClick = { if (!t.recurring || t.rule != null) repeatDialog = true }) {
                    Value(t.rule?.let { repeatShort(ctx, it) } ?: if (t.recurring) stringResource(R.string.repeat_unsupported_short) else stringResource(R.string.repeat_never))
                }
                GrpDivider()
                Fr(ic.repeat, stringResource(R.string.repeat_end), onClick = { if (t.rule != null) repeatDialog = true }) { Value(t.rule?.let { repeatEnd(ctx, it) } ?: stringResource(R.string.repeat_end_none)) }
                GrpDivider()
                Fr(ic.bell, stringResource(R.string.early_reminder), onClick = { if (t.remindDate != null) earlyDialog = true }) { Value(earlyLabel(t.earlyOffsetMin)) }
            }

            Grp {
                Fr(ic.list, stringResource(R.string.list)) {
                    Box(Modifier.size(12.dp).clip(CircleShape).background(parseColor(list?.color, MaterialTheme.colorScheme.primary)))
                    Text(list?.name.orEmpty(), style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
                GrpDivider()
                val myTags = d.tagsOf[t.id].orEmpty()
                Fr(R.drawable.ic_hash, stringResource(R.string.tags), onClick = { tagDialog = true }) {
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(6.dp)) { myTags.forEach { g -> TagChip(g.name, g.color, height = 28.dp) } }
                    if (myTags.isEmpty()) Ic(ic.plus, tint = MaterialTheme.colorScheme.onSurfaceVariant, size = 20.dp)
                }
            }

            // the lower part of the design (Detail úkolu – dole)
            Grp(Modifier.padding(top = 4.dp)) {
                if (d.shared(t.listId)) {
                    Fr(
                        ic.user, stringResource(R.string.assignee), onClick = { assignPicker = true },
                    ) {
                        val who = people.find { it.id == t.assigneeId }
                        if (who != null) Avatar(who.name.ifBlank { "?" }, 24)
                        Value(who?.name?.let { if (t.assigneeId == d.userId) "$it (${stringResource(R.string.you)})" else it } ?: stringResource(R.string.nobody))
                    }
                    GrpDivider()
                }
                Fr(ic.flag, stringResource(R.string.flag)) { Switch(t.flagged, { vm.setFields(t, mapOf("flagged" to JsonPrimitive(it))) }) }
                GrpDivider()
                Fr(R.drawable.ic_exclamation, stringResource(R.string.priority), onClick = { priorityDialog = true }) { Value(stringResource(priorities[t.priority.coerceIn(0, 3)])) }
            }

            if (t.parentId == null) {
                SectionLabel(stringResource(R.string.subtasks), height = 32.dp, bottom = 4.dp)
                Grp {
                    subtasks.forEach { s ->
                        Row(Modifier.fillMaxWidth().padding(horizontal = 16.dp).height(52.dp), horizontalArrangement = Arrangement.spacedBy(16.dp), verticalAlignment = Alignment.CenterVertically) {
                            val col = parseColor(list?.color, MaterialTheme.colorScheme.primary)
                            Box(
                                Modifier.size(24.dp).clip(CircleShape).then(if (s.completedAt != null) Modifier.background(col) else Modifier.border(2.dp, col, CircleShape)).clickable { vm.toggleDone(s) },
                                Alignment.Center,
                            ) { if (s.completedAt != null) Ic(ic.check, tint = androidx.compose.ui.graphics.Color.White, size = 16.dp) }
                            Text(s.title, Modifier.weight(1f), style = MaterialTheme.typography.bodyLarge,
                                textDecoration = if (s.completedAt != null) androidx.compose.ui.text.style.TextDecoration.LineThrough else null,
                                color = if (s.completedAt != null) MaterialTheme.colorScheme.onSurfaceVariant else MaterialTheme.colorScheme.onSurface)
                        }
                        GrpDivider()
                    }
                    Row(Modifier.fillMaxWidth().height(52.dp).padding(horizontal = 16.dp), horizontalArrangement = Arrangement.spacedBy(16.dp), verticalAlignment = Alignment.CenterVertically) {
                        Ic(ic.plus, tint = MaterialTheme.colorScheme.primary)
                        BasicTextField(
                            newSub, { newSub = it }, Modifier.weight(1f), singleLine = true,
                            textStyle = MaterialTheme.typography.bodyLarge.copy(color = MaterialTheme.colorScheme.onSurface), cursorBrush = SolidColor(MaterialTheme.colorScheme.primary),
                            keyboardOptions = KeyboardOptions(imeAction = ImeAction.Done), keyboardActions = KeyboardActions(onDone = { if (newSub.isNotBlank()) { vm.addTask(t.listId, newSub, parentId = t.id); newSub = "" } }),
                            decorationBox = { inner -> Box { if (newSub.isEmpty()) Text(stringResource(R.string.add_subtask), style = MaterialTheme.typography.bodyLarge, color = MaterialTheme.colorScheme.primary); inner() } },
                        )
                    }
                }
            }

            SectionLabel(stringResource(R.string.attachments), height = 32.dp, bottom = 4.dp)
            Grp {
                d.attachments[t.id].orEmpty().forEach { f ->
                    Fr(
                        ic.clip, f.filename,
                        stringResource(if (f.uploaded) R.string.att_uploaded else R.string.att_waiting) + " · " + android.text.format.Formatter.formatShortFileSize(ctx, f.size),
                        subColor = if (f.uploaded) MaterialTheme.colorScheme.onSurfaceVariant else MaterialTheme.colorScheme.tertiary, onClick = if (f.uploaded) ({ vm.openAttachment(f) }) else null,
                    ) { IconButton({ vm.removeAttachment(f, t.listId) }) { Ic(ic.trash, size = 20.dp, tint = MaterialTheme.colorScheme.onSurfaceVariant, description = stringResource(R.string.delete)) } }
                    GrpDivider()
                }
                Fr(ic.clip, stringResource(R.string.add_attachment), onClick = { pick.launch(arrayOf("*/*")) }, leading = { Ic(ic.clip, tint = MaterialTheme.colorScheme.primary) }, sub = null)
            }

            Box(Modifier.padding(start = 16.dp, end = 16.dp, top = 8.dp, bottom = 24.dp).fillMaxWidth()) {
                OutlinedButton(
                    { val gone = vm.deleteTask(t); onBack(); notify(taskDeleted) { vm.restoreTasks(gone) } },
                    Modifier.fillMaxWidth().height(40.dp), border = androidx.compose.foundation.BorderStroke(1.dp, MaterialTheme.colorScheme.outlineVariant),
                ) { Text(stringResource(R.string.delete_task), style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.error) }
            }
        }
    }

    if (repeatDialog) RepeatDialog(t.rule, t.remindDate ?: d.today, { repeatDialog = false }) { vm.setRepeat(t, it); repeatDialog = false }
    if (earlyDialog) AlertDialog(
        { earlyDialog = false }, title = { Text(stringResource(R.string.early_reminder)) },
        text = { Column { cz.remio.core.model.EARLY_OFFSETS.forEach { m -> TextButton({ vm.setEarlyOffset(t, m); earlyDialog = false }) { Text(earlyLabel(m)) } } } },
        confirmButton = {}, dismissButton = { TextButton({ earlyDialog = false }) { Text(stringResource(R.string.cancel)) } },
    )
    if (priorityDialog) AlertDialog(
        { priorityDialog = false }, title = { Text(stringResource(R.string.priority)) },
        text = { Column { priorities.forEachIndexed { p, label -> TextButton({ vm.setFields(t, mapOf("priority" to JsonPrimitive(p))); priorityDialog = false }) { Text(stringResource(label)) } } } },
        confirmButton = {}, dismissButton = { TextButton({ priorityDialog = false }) { Text(stringResource(R.string.cancel)) } },
    )
    if (tagDialog) {
        var name by remember { mutableStateOf("") }
        AlertDialog(
            { tagDialog = false }, title = { Text(stringResource(R.string.tags)) },
            text = {
                Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                        d.tagsOf[t.id].orEmpty().forEach { g -> TagChip(g.name, g.color, modifier = Modifier.clickable { vm.removeTag(t, g.id) }) }
                    }
                    OutlinedTextField(name, { name = it }, singleLine = true, placeholder = { Text(stringResource(R.string.add_tag)) },
                        keyboardOptions = KeyboardOptions(imeAction = ImeAction.Done), keyboardActions = KeyboardActions(onDone = { vm.addTag(t, name); name = "" }))
                }
            },
            confirmButton = { TextButton({ vm.addTag(t, name); name = ""; tagDialog = false }, enabled = name.isNotBlank()) { Text(stringResource(R.string.add)) } },
            dismissButton = { TextButton({ tagDialog = false }) { Text(stringResource(R.string.finish)) } },
        )
    }
    if (assignPicker) AlertDialog(
        { assignPicker = false }, title = { Text(stringResource(R.string.assignee)) },
        text = {
            Column {
                TextButton({ vm.setAssignee(t, null); assignPicker = false }) { Text(stringResource(R.string.nobody)) }
                people.forEach { m -> TextButton({ vm.setAssignee(t, m.id); assignPicker = false }) { Text(m.name + if (m.id == d.userId) " (${stringResource(R.string.you)})" else "") } }
            }
        },
        confirmButton = {}, dismissButton = { TextButton({ assignPicker = false }) { Text(stringResource(R.string.cancel)) } },
    )
    if (datePicker) {
        val st = rememberDatePickerState(initialSelectedDateMillis = t.remindDate?.let { LocalDate.parse(it).atStartOfDay().toInstant(ZoneOffset.UTC).toEpochMilli() })
        DatePickerDialog(
            { datePicker = false },
            confirmButton = { TextButton({ st.selectedDateMillis?.let { vm.setDate(t, Instant.ofEpochMilli(it).atZone(ZoneOffset.UTC).toLocalDate().toString()) }; datePicker = false }) { Text(stringResource(R.string.ok)) } },
            dismissButton = { TextButton({ datePicker = false }) { Text(stringResource(R.string.cancel)) } },
        ) { DatePicker(st) }
    }
    if (timePicker) {
        val (h, m) = (t.remindTime ?: "09:00").split(":").map { it.toIntOrNull() ?: 0 }
        val st = rememberTimePickerState(h, m, is24Hour = true)
        AlertDialog(
            { timePicker = false }, text = { TimePicker(st) },
            confirmButton = { TextButton({ vm.setTime(t, "%02d:%02d".format(st.hour, st.minute)); timePicker = false }) { Text(stringResource(R.string.ok)) } },
            dismissButton = { TextButton({ timePicker = false }) { Text(stringResource(R.string.cancel)) } },
        )
    }
}
