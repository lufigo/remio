package cz.remio.android.ui

import androidx.annotation.DrawableRes
import androidx.compose.foundation.layout.size
import androidx.compose.material3.Icon
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import cz.remio.android.R

/** Icons are Tabler outline (D-046), shipped as vector drawables. */
@Composable
fun Ic(@DrawableRes id: Int, modifier: Modifier = Modifier, tint: Color = Color.Unspecified, size: Dp = 24.dp, description: String? = null) =
    Icon(painterResource(id), description, modifier.size(size), tint = if (tint == Color.Unspecified) androidx.compose.material3.LocalContentColor.current else tint)

object ic {
    val back = R.drawable.ic_arrow_left; val check = R.drawable.ic_check; val plus = R.drawable.ic_plus; val dots = R.drawable.ic_dots_vertical
    val cal = R.drawable.ic_calendar; val alarm = R.drawable.ic_alarm; val inbox = R.drawable.ic_inbox; val clip = R.drawable.ic_paperclip; val flag = R.drawable.ic_flag
    val list = R.drawable.ic_list; val user = R.drawable.ic_user; val users = R.drawable.ic_users; val repeat = R.drawable.ic_repeat
    val refresh = R.drawable.ic_refresh; val x = R.drawable.ic_x; val trash = R.drawable.ic_trash; val checks = R.drawable.ic_checks
    val menu = R.drawable.ic_menu; val clock = R.drawable.ic_clock; val search = R.drawable.ic_search; val settings = R.drawable.ic_adjustments; val alert = R.drawable.ic_alert_triangle; val edit = R.drawable.ic_pencil; val bell = R.drawable.ic_bell; val battery = R.drawable.ic_battery; val circleCheck = R.drawable.ic_circle_check; val logout = R.drawable.ic_logout; val chevron = R.drawable.ic_chevron_right
    val eye = R.drawable.ic_eye; val eyeOff = R.drawable.ic_eye_off; val key = R.drawable.ic_key; val login = R.drawable.ic_login_2
    val chevronDown = R.drawable.ic_chevron_down; val folder = R.drawable.ic_folder; val file = R.drawable.ic_file_text; val template = R.drawable.ic_template
    val history = R.drawable.ic_history; val message = R.drawable.ic_message; val share = R.drawable.ic_share_3; val link = R.drawable.ic_link; val copy = R.drawable.ic_copy; val download = R.drawable.ic_download; val upload = R.drawable.ic_upload; val tag = R.drawable.ic_tag
}
