package cz.remio.android.ui

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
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
import androidx.compose.material3.rememberDatePickerState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import cz.remio.android.R
import cz.remio.core.model.RepeatEnd
import cz.remio.core.model.RepeatRule
import cz.remio.core.model.buildRule
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneOffset

private val WEEKDAY_LABELS = listOf(R.string.wd_mo, R.string.wd_tu, R.string.wd_we, R.string.wd_th, R.string.wd_fr, R.string.wd_sa, R.string.wd_su)

/** Repeat of a task (design: Opakování). The editor builds the rule through [buildRule], so what it saves is what every client can read. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun RepeatDialog(current: RepeatRule?, anchorDate: String, onDismiss: () -> Unit, onSave: (RepeatRule?) -> Unit) {
    var freq by remember { mutableStateOf(current?.freq) }
    var interval by remember { mutableStateOf((current?.interval ?: 1).toString()) }
    var weekdays by remember { mutableStateOf(current?.weekdays?.toSet() ?: emptySet()) }
    var fromCompletion by remember { mutableStateOf(current?.completionMode ?: false) }
    var endKind by remember { mutableStateOf(when (current?.end) { is RepeatEnd.OnDate -> 1; is RepeatEnd.Count -> 2; else -> 0 }) }
    var endDate by remember { mutableStateOf((current?.end as? RepeatEnd.OnDate)?.date ?: LocalDate.parse(anchorDate).plusMonths(1).toString()) }
    var endCount by remember { mutableStateOf(((current?.end as? RepeatEnd.Count)?.count ?: 10).toString()) }
    var datePicker by remember { mutableStateOf(false) }

    AlertDialog(
        onDismissRequest = onDismiss, title = { Text(stringResource(R.string.repeats)) },
        text = {
            Column(Modifier.verticalScroll(rememberScrollState()), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    FilterChip(freq == null, { freq = null }, label = { Text(stringResource(R.string.repeat_never)) })
                    FilterChip(freq == "day", { freq = "day" }, label = { Text(stringResource(R.string.repeat_daily)) })
                    FilterChip(freq == "week", { freq = "week" }, label = { Text(stringResource(R.string.repeat_weekly)) })
                }
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    FilterChip(freq == "month", { freq = "month" }, label = { Text(stringResource(R.string.repeat_monthly)) })
                    FilterChip(freq == "year", { freq = "year" }, label = { Text(stringResource(R.string.repeat_yearly)) })
                }
                if (freq != null) {
                    OutlinedTextField(interval, { interval = it.filter(Char::isDigit).take(3) }, label = { Text(stringResource(R.string.repeat_every)) }, singleLine = true,
                        keyboardOptions = androidx.compose.foundation.text.KeyboardOptions(keyboardType = KeyboardType.Number))
                    if (freq == "week") Row(horizontalArrangement = Arrangement.spacedBy(4.dp)) {
                        WEEKDAY_LABELS.forEachIndexed { i, l -> FilterChip((i + 1) in weekdays, { weekdays = if ((i + 1) in weekdays) weekdays - (i + 1) else weekdays + (i + 1) }, label = { Text(stringResource(l)) }) }
                    }
                    Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) {
                        Column(Modifier.weight(1f)) {
                            Text(stringResource(R.string.repeat_from_completion))
                            Text(stringResource(R.string.repeat_from_completion_text), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant)
                        }
                        Switch(fromCompletion, { fromCompletion = it })
                    }
                    Text(stringResource(R.string.repeat_end), style = MaterialTheme.typography.titleSmall, color = MaterialTheme.colorScheme.primary)
                    Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                        FilterChip(endKind == 0, { endKind = 0 }, label = { Text(stringResource(R.string.repeat_end_never)) })
                        FilterChip(endKind == 1, { endKind = 1 }, label = { Text(stringResource(R.string.repeat_end_date)) })
                        FilterChip(endKind == 2, { endKind = 2 }, label = { Text(stringResource(R.string.repeat_end_count)) })
                    }
                    if (endKind == 1) OutlinedButton({ datePicker = true }) { Text(endDate) }
                    if (endKind == 2) OutlinedTextField(endCount, { endCount = it.filter(Char::isDigit).take(4) }, label = { Text(stringResource(R.string.repeat_end_count_label)) }, singleLine = true,
                        keyboardOptions = androidx.compose.foundation.text.KeyboardOptions(keyboardType = KeyboardType.Number))
                }
            }
        },
        confirmButton = {
            TextButton({
                val end = when (endKind) { 1 -> RepeatEnd.OnDate(endDate); 2 -> RepeatEnd.Count(endCount.toIntOrNull() ?: 1); else -> RepeatEnd.Never }
                onSave(buildRule(freq, interval.toIntOrNull() ?: 1, weekdays, fromCompletion, end, anchorDate))
            }) { Text(stringResource(R.string.save)) }
        },
        dismissButton = { TextButton(onDismiss) { Text(stringResource(R.string.cancel)) } },
    )
    if (datePicker) {
        val st = rememberDatePickerState(initialSelectedDateMillis = LocalDate.parse(endDate).atStartOfDay().toInstant(ZoneOffset.UTC).toEpochMilli())
        DatePickerDialog(
            { datePicker = false },
            confirmButton = { TextButton({ st.selectedDateMillis?.let { endDate = Instant.ofEpochMilli(it).atZone(ZoneOffset.UTC).toLocalDate().toString() }; datePicker = false }) { Text(stringResource(R.string.ok)) } },
            dismissButton = { TextButton({ datePicker = false }) { Text(stringResource(R.string.cancel)) } },
        ) { DatePicker(st) }
    }
}

@Composable
fun repeatSummary(r: RepeatRule): String {
    val days = WEEKDAY_LABELS.map { stringResource(it) }
    val base = when (r.freq) {
        "day" -> stringResource(R.string.repeat_day, r.interval)
        "week" -> stringResource(R.string.repeat_week, r.interval) + (r.weekdays?.joinToString(", ", " (", ")") { days[it - 1] } ?: "")
        "month" -> stringResource(R.string.repeat_month, r.interval)
        else -> stringResource(R.string.repeat_year, r.interval)
    }
    val end = when (val e = r.end) {
        RepeatEnd.Never -> ""
        is RepeatEnd.OnDate -> " · " + stringResource(R.string.repeat_until, e.date)
        is RepeatEnd.Count -> " · " + stringResource(R.string.repeat_times, e.count)
    }
    return base + end + if (r.completionMode) " · " + stringResource(R.string.repeat_from_completion_short) else ""
}

/** Early reminder choices. */
@Composable
fun earlyLabel(minutes: Int?): String = when (minutes) {
    null -> stringResource(R.string.none)
    1440 -> stringResource(R.string.early_day)
    60 -> stringResource(R.string.early_hour)
    else -> stringResource(R.string.early_minutes, minutes)
}
