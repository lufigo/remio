package cz.remio.android.ui

import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.statusBarsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.DatePicker
import androidx.compose.material3.DatePickerDialog
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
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
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import cz.remio.android.MainViewModel
import cz.remio.android.R
import cz.remio.core.model.RepeatRule
import kotlinx.serialization.json.JsonPrimitive
import java.time.Instant
import java.time.ZoneOffset

/** Text is saved when the field loses focus, not on every key, so one edit is one change in the queue. */
@Composable
private fun BlurField(value: String, label: String, singleLine: Boolean, onCommit: (String) -> Unit) {
    var text by remember(value) { mutableStateOf(value) }
    OutlinedTextField(
        text, { text = it }, Modifier.fillMaxWidth().onFocusChanged { if (!it.isFocused && text != value) onCommit(text) },
        label = { Text(label) }, singleLine = singleLine, minLines = if (singleLine) 1 else 3,
    )
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun DetailScreen(vm: MainViewModel, taskId: String, onBack: () -> Unit, notify: (String, () -> Unit) -> Unit, showBack: Boolean = true) {
    val data by vm.data.collectAsStateWithLifecycle()
    val d = data ?: return
    val t = d.tasks.find { it.id == taskId }
    if (t == null) { onBack(); return } // deleted on another device
    val subtasks = d.tasks.filter { it.parentId == t.id }.sortedBy { it.position }
    var datePicker by remember { mutableStateOf(false) }
    var timePicker by remember { mutableStateOf(false) }
    var newSub by remember { mutableStateOf("") }
    var assignPicker by remember { mutableStateOf(false) }
    var repeatDialog by remember { mutableStateOf(false) }
    var earlyDialog by remember { mutableStateOf(false) }
    val names by vm.memberNames.collectAsStateWithLifecycle()
    val people = names[t.listId].orEmpty()
    val taskDeleted = stringResource(R.string.task_deleted)

    Column(Modifier.fillMaxSize().statusBarsPadding().navigationBarsPadding().imePadding()) {
        Row(Modifier.fillMaxWidth().padding(horizontal = 4.dp), verticalAlignment = Alignment.CenterVertically) {
            if (showBack) IconButton(onBack) { Ic(ic.back, description = stringResource(R.string.back)) } else androidx.compose.foundation.layout.Spacer(Modifier.padding(start = 12.dp))
            Text(d.lists.find { it.id == t.listId }?.name.orEmpty(), Modifier.weight(1f), style = MaterialTheme.typography.titleMedium)
            IconButton({ vm.toggleDone(t) }) { Ic(ic.circleCheck, tint = if (t.completedAt != null) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.onSurfaceVariant) }
            IconButton({ val gone = vm.deleteTask(t); onBack(); notify(taskDeleted) { vm.restoreTasks(gone) } }) { Ic(ic.trash, tint = MaterialTheme.colorScheme.error, description = stringResource(R.string.delete)) }
        }
        Column(Modifier.weight(1f).verticalScroll(rememberScrollState()).padding(horizontal = 16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            BlurField(t.title, stringResource(R.string.title), true) { if (it.isNotBlank()) vm.setFields(t, mapOf("title" to JsonPrimitive(it.trim()))) }
            BlurField(t.notes, stringResource(R.string.notes), false) { vm.setFields(t, mapOf("notes" to JsonPrimitive(it))) }

            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                Ic(ic.cal); Text(stringResource(R.string.date), Modifier.weight(1f).padding(start = 16.dp))
                OutlinedButton({ datePicker = true }) { Text(t.remindDate ?: stringResource(R.string.none)) }
                if (t.remindDate != null) IconButton({ vm.setDate(t, null) }) { Ic(ic.x, size = 18.dp) }
            }
            if (t.remindDate != null) Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                Ic(ic.refresh, tint = androidx.compose.ui.graphics.Color.Transparent); Text(stringResource(R.string.time), Modifier.weight(1f).padding(start = 16.dp))
                OutlinedButton({ timePicker = true }) { Text(t.remindTime ?: stringResource(R.string.none)) }
                if (t.remindTime != null) IconButton({ vm.setTime(t, null) }) { Ic(ic.x, size = 18.dp) }
            }
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                Ic(ic.repeat); Text(stringResource(R.string.repeats), Modifier.weight(1f).padding(start = 16.dp))
                OutlinedButton({ if (!t.recurring || t.rule != null) repeatDialog = true }) {
                    Text(t.rule?.let { repeatSummary(it) } ?: if (t.recurring) stringResource(R.string.repeat_unsupported) else stringResource(R.string.repeat_never), maxLines = 1)
                }
            }
            if (t.remindDate != null) Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                Ic(ic.bell); Text(stringResource(R.string.early_reminder), Modifier.weight(1f).padding(start = 16.dp))
                OutlinedButton({ earlyDialog = true }) { Text(earlyLabel(t.earlyOffsetMin)) }
            }
            if (d.shared(t.listId)) Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                Ic(ic.user); Text(stringResource(R.string.assignee), Modifier.weight(1f).padding(start = 16.dp))
                OutlinedButton({ assignPicker = true }) { Text(people.find { it.id == t.assigneeId }?.name?.let { if (t.assigneeId == d.userId) "$it (${stringResource(R.string.you)})" else it } ?: stringResource(R.string.nobody)) }
            }
            Row(verticalAlignment = Alignment.CenterVertically) {
                Ic(ic.alarm); Text(stringResource(R.string.urgent_alarm), Modifier.weight(1f).padding(start = 16.dp))
                Switch(t.urgent, { vm.setFields(t, mapOf("urgent" to JsonPrimitive(it))) })
            }
            Row(verticalAlignment = Alignment.CenterVertically) {
                Ic(ic.flag); Text(stringResource(R.string.flag), Modifier.weight(1f).padding(start = 16.dp))
                Switch(t.flagged, { vm.setFields(t, mapOf("flagged" to JsonPrimitive(it))) })
            }
            Text(stringResource(R.string.priority), style = MaterialTheme.typography.titleSmall, color = MaterialTheme.colorScheme.primary)
            Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                listOf(R.string.none, R.string.priority_low, R.string.priority_medium, R.string.priority_high).forEachIndexed { p, label ->
                    FilterChip(t.priority == p, { vm.setFields(t, mapOf("priority" to JsonPrimitive(p))) }, label = { Text(stringResource(label), maxLines = 1) })
                }
            }
            // tags
            val myTags = d.tagsOf[t.id].orEmpty()
            Text(stringResource(R.string.tags), style = MaterialTheme.typography.titleSmall, color = MaterialTheme.colorScheme.primary)
            androidx.compose.foundation.layout.FlowRow(horizontalArrangement = Arrangement.spacedBy(8.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                myTags.forEach { g -> androidx.compose.material3.InputChip(false, { vm.removeTag(t, g.id) }, label = { Text("#" + g.name) }, trailingIcon = { Ic(ic.x, size = 16.dp) }) }
            }
            var newTag by remember { mutableStateOf("") }
            OutlinedTextField(
                newTag, { newTag = it }, Modifier.fillMaxWidth(), singleLine = true, placeholder = { Text(stringResource(R.string.add_tag)) },
                keyboardOptions = androidx.compose.foundation.text.KeyboardOptions(imeAction = androidx.compose.ui.text.input.ImeAction.Done),
                keyboardActions = androidx.compose.foundation.text.KeyboardActions(onDone = { vm.addTag(t, newTag); newTag = "" }),
            )
            // attachments
            val files = d.attachments[t.id].orEmpty()
            val pick = androidx.activity.compose.rememberLauncherForActivityResult(androidx.activity.result.contract.ActivityResultContracts.OpenDocument()) { uri -> uri?.let { vm.addAttachment(t, it) } }
            Text(stringResource(R.string.attachments), style = MaterialTheme.typography.titleSmall, color = MaterialTheme.colorScheme.primary)
            files.forEach { f ->
                Row(Modifier.fillMaxWidth().clickable(enabled = f.uploaded) { vm.openAttachment(f) }.padding(vertical = 6.dp), verticalAlignment = Alignment.CenterVertically) {
                    Ic(ic.clip, tint = MaterialTheme.colorScheme.onSurfaceVariant)
                    Column(Modifier.weight(1f).padding(horizontal = 16.dp)) {
                        Text(f.filename)
                        Text(
                            stringResource(if (f.uploaded) R.string.att_uploaded else R.string.att_waiting) + " · " + android.text.format.Formatter.formatShortFileSize(androidx.compose.ui.platform.LocalContext.current, f.size),
                            style = MaterialTheme.typography.bodySmall, color = if (f.uploaded) MaterialTheme.colorScheme.onSurfaceVariant else MaterialTheme.colorScheme.tertiary,
                        )
                    }
                    IconButton({ vm.removeAttachment(f, t.listId) }) { Ic(ic.trash, size = 20.dp, description = stringResource(R.string.delete)) }
                }
            }
            OutlinedButton({ pick.launch(arrayOf("*/*")) }, Modifier.fillMaxWidth()) { Ic(ic.plus); Text(stringResource(R.string.add_attachment), Modifier.padding(start = 8.dp)) }
            if (t.parentId == null) {
                Text(stringResource(R.string.subtasks), style = MaterialTheme.typography.titleSmall, color = MaterialTheme.colorScheme.primary)
                subtasks.forEach { s -> TaskRow(s, emptyList(), null, MaterialTheme.colorScheme.primary, d.today, onToggle = { vm.toggleDone(s) }) }
                OutlinedTextField(
                    newSub, { newSub = it }, Modifier.fillMaxWidth(), singleLine = true, placeholder = { Text(stringResource(R.string.add_subtask)) },
                    keyboardOptions = androidx.compose.foundation.text.KeyboardOptions(imeAction = androidx.compose.ui.text.input.ImeAction.Done),
                    keyboardActions = androidx.compose.foundation.text.KeyboardActions(onDone = { if (newSub.isNotBlank()) { vm.addTask(t.listId, newSub, parentId = t.id); newSub = "" } }),
                )
            }
        }
    }

    if (repeatDialog) RepeatDialog(t.rule, t.remindDate ?: d.today, { repeatDialog = false }) { vm.setRepeat(t, it); repeatDialog = false }
    if (earlyDialog) AlertDialog(
        { earlyDialog = false }, title = { Text(stringResource(R.string.early_reminder)) },
        text = { Column { cz.remio.core.model.EARLY_OFFSETS.forEach { m -> TextButton({ vm.setEarlyOffset(t, m); earlyDialog = false }) { Text(earlyLabel(m)) } } } },
        confirmButton = {}, dismissButton = { TextButton({ earlyDialog = false }) { Text(stringResource(R.string.cancel)) } },
    )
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
        val st = rememberDatePickerState(initialSelectedDateMillis = t.remindDate?.let { java.time.LocalDate.parse(it).atStartOfDay().toInstant(ZoneOffset.UTC).toEpochMilli() })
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
