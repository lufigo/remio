package cz.remio.android.ui

import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.ColumnScope
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.RowScope
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import cz.remio.core.model.TablerIndex

/** Building blocks that follow m3.css of the design, so every screen gets the same rhythm: 16 dp gutters, 56 dp rows, 20 dp grouped surfaces. */

/** `.sl`: a blue section label, aligned to the bottom of a 44 dp (or [height]) band. */
@Composable
fun SectionLabel(text: String, modifier: Modifier = Modifier, height: Dp = 44.dp, bottom: Dp = 8.dp) {
    Box(modifier.fillMaxWidth().height(height).padding(start = 16.dp, end = 16.dp, bottom = bottom), Alignment.BottomStart) {
        Text(text, style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.primary)
    }
}

/** `.grp-h`: a small grey group header inside a task list. */
@Composable
fun GroupHeader(text: String, late: Boolean = false) = Text(
    text, Modifier.padding(start = 16.dp, end = 16.dp, top = 12.dp, bottom = 4.dp), style = MaterialTheme.typography.labelLarge,
    color = if (late) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.onSurfaceVariant,
)

/** `.grp`: rows on a tinted surface with 20 dp corners, 16 dp from the screen edge. */
@Composable
fun Grp(modifier: Modifier = Modifier, content: @Composable ColumnScope.() -> Unit) = Column(
    modifier.padding(start = 16.dp, end = 16.dp, bottom = 12.dp).fillMaxWidth().clip(RoundedCornerShape(20.dp)).background(MaterialTheme.colorScheme.surfaceContainerLow),
    content = content,
)

@Composable
fun GrpDivider() = HorizontalDivider(color = MaterialTheme.colorScheme.outlineVariant.copy(alpha = .55f))

/** `.fr`: a row of a group: leading icon, title with an optional second line, trailing value or control. */
@Composable
fun Fr(
    icon: Int? = null, title: String, sub: String? = null, subColor: Color = Color.Unspecified, onClick: (() -> Unit)? = null, titleColor: Color = Color.Unspecified,
    modifier: Modifier = Modifier, leading: (@Composable () -> Unit)? = null, trailing: (@Composable RowScope.() -> Unit)? = null,
) {
    Row(
        modifier.fillMaxWidth().heightIn(min = 56.dp).then(if (onClick != null) Modifier.clickable(onClick = onClick) else Modifier).padding(horizontal = 16.dp, vertical = 8.dp),
        horizontalArrangement = Arrangement.spacedBy(16.dp), verticalAlignment = Alignment.CenterVertically,
    ) {
        leading?.invoke() ?: icon?.let { Ic(it, tint = if (titleColor == Color.Unspecified) MaterialTheme.colorScheme.onSurfaceVariant else titleColor) }
        Column(Modifier.weight(1f)) {
            Text(title, style = MaterialTheme.typography.bodyLarge, color = titleColor)
            sub?.let { Text(it, style = MaterialTheme.typography.bodyMedium, color = if (subColor == Color.Unspecified) MaterialTheme.colorScheme.primary else subColor) }
        }
        trailing?.invoke(this)
    }
}

/** A value with a chevron on the right of a row (`.v`). */
@Composable
fun RowScope.Value(text: String, chevron: Boolean = true) {
    Text(text, style = MaterialTheme.typography.bodyMedium, color = MaterialTheme.colorScheme.onSurfaceVariant)
    if (chevron) Ic(ic.chevron, tint = MaterialTheme.colorScheme.onSurfaceVariant, size = 20.dp)
}

/** `.note`: a small explanation under a group. */
@Composable
fun Note(text: String, modifier: Modifier = Modifier) = Text(
    text, modifier.padding(start = 32.dp, end = 32.dp, bottom = 12.dp), style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant,
)

/** `.cir40`: the colour circle of a list with its icon in white. */
@Composable
fun ListCircle(color: Color, icon: TablerIndex.Icon?, size: Dp = 40.dp, glyph: Dp = 20.dp) =
    Box(Modifier.size(size).clip(CircleShape).background(color), Alignment.Center) { ListIcon(icon, glyph) }

/** A coloured tag chip. */
@Composable
fun TagChip(name: String, hex: String?, height: Dp = 32.dp, modifier: Modifier = Modifier) {
    val (bg, fg) = tagColors(hex)
    Box(modifier.height(height).clip(RoundedCornerShape(8.dp)).background(bg).padding(horizontal = 12.dp), Alignment.Center) {
        Text("#$name", style = MaterialTheme.typography.labelLarge, color = fg, maxLines = 1)
    }
}

/** Filter chips as in the design: grey icons and text, the selected one on the secondary container with a dark check. */
@Composable
fun chipColors() = androidx.compose.material3.FilterChipDefaults.filterChipColors(
    labelColor = MaterialTheme.colorScheme.onSurfaceVariant, iconColor = MaterialTheme.colorScheme.onSurfaceVariant,
    selectedContainerColor = MaterialTheme.colorScheme.secondaryContainer, selectedLabelColor = MaterialTheme.colorScheme.onSurface, selectedLeadingIconColor = MaterialTheme.colorScheme.onSurface,
)
