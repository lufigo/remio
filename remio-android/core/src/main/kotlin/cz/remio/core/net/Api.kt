package cz.remio.core.net

import cz.remio.core.sync.Change
import cz.remio.core.sync.Rec
import kotlinx.serialization.SerialName
import kotlinx.serialization.Serializable
import kotlinx.serialization.json.Json
import okhttp3.Authenticator
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response
import okhttp3.Route
import retrofit2.Retrofit
import retrofit2.converter.kotlinx.serialization.asConverterFactory
import retrofit2.http.Body
import retrofit2.http.DELETE
import retrofit2.http.Path
import retrofit2.http.PUT
import retrofit2.http.Streaming
import retrofit2.http.GET
import retrofit2.http.HTTP
import retrofit2.http.POST
import retrofit2.http.Query
import java.util.concurrent.TimeUnit

@Serializable data class OidcConfig(val name: String = "SSO", val issuer: String, @SerialName("client_id") val clientId: String, val scopes: List<String> = emptyList())

/**
 * How to sign in to a server (D-075). Servers before local accounts send only the top-level issuer, client_id and
 * scopes: they have OIDC and nothing else.
 */
@Serializable data class AuthConfig(
    val oidc: OidcConfig? = null, val local: Boolean = false, val registration: Boolean = false, val mail: Boolean = false, val setup: Boolean = false,
    val issuer: String? = null, @SerialName("client_id") val clientId: String? = null, val scopes: List<String> = emptyList(),
) {
    val provider: OidcConfig? get() = oidc ?: if (issuer != null && clientId != null) OidcConfig("PocketID", issuer, clientId, scopes) else null
}
@Serializable data class DeviceInfo(val name: String, val platform: String = "android", @SerialName("app_version") val appVersion: String)
@Serializable data class TokenRequest(
    val code: String, @SerialName("code_verifier") val codeVerifier: String,
    @SerialName("redirect_uri") val redirectUri: String, val device: DeviceInfo,
)
@Serializable data class LoginRequest(val email: String, val password: String, val device: DeviceInfo)
@Serializable data class RegisterRequest(val name: String, val email: String, val password: String, val device: DeviceInfo)
/** 200 has the tokens, 202 only `status: verify_email` (the account waits for the link in the email). */
@Serializable data class RegisterResponse(
    @SerialName("access_token") val accessToken: String? = null, @SerialName("refresh_token") val refreshToken: String? = null,
    @SerialName("device_id") val deviceId: String? = null, val status: String? = null,
)
@Serializable data class EmailRequest(val email: String)
@Serializable data class ForgotResponse(val mail: Boolean = false)
@Serializable data class PasswordChange(@SerialName("current_password") val current: String? = null, @SerialName("new_password") val new: String)
@Serializable data class RefreshRequest(@SerialName("refresh_token") val refreshToken: String)
@Serializable data class TokenResponse(
    @SerialName("access_token") val accessToken: String, @SerialName("refresh_token") val refreshToken: String,
    @SerialName("expires_in") val expiresIn: Int = 0, @SerialName("device_id") val deviceId: String? = null,
    @SerialName("server_hlc") val serverHlc: String? = null,
)
@Serializable data class Prefs(
    @SerialName("all_day_time") val allDayTime: String? = null, @SerialName("notify_assigned") val notifyAssigned: Boolean? = null, val locale: String? = null,
)
@Serializable data class Me(
    val id: String, @SerialName("display_name") val displayName: String = "", val role: String = "user",
    @SerialName("device_id") val deviceId: String? = null, val prefs: Prefs? = null,
    val email: String? = null, @SerialName("has_password") val hasPassword: Boolean = false, val oidc: Boolean = true,
)
/** A UnifiedPush registration: where to post and the Web Push keys to encrypt for (RFC 8291, D-086). */
@Serializable data class UnifiedPushToken(val endpoint: String, val p256dh: String, val auth: String)

/** The token is a plain string for FCM and an object for UnifiedPush, as the server expects. */
@Serializable data class PushToken(val provider: String, val token: kotlinx.serialization.json.JsonElement) {
    companion object {
        fun fcm(token: String) = PushToken("fcm", kotlinx.serialization.json.JsonPrimitive(token))
        fun unifiedPush(t: UnifiedPushToken) = PushToken("unifiedpush", RemioJson.encodeToJsonElement(UnifiedPushToken.serializer(), t))
    }
}
@Serializable data class VapidKey(@SerialName("public_key") val publicKey: String)
@Serializable data class PushRequest(@SerialName("device_id") val deviceId: String, val changes: List<Change>)
@Serializable data class ApiError(val code: String = "error")
@Serializable data class ChangeResult(@SerialName("change_id") val changeId: String, val status: String, val error: ApiError? = null)
@Serializable data class PushResponse(val results: List<ChangeResult> = emptyList(), @SerialName("server_hlc") val serverHlc: String? = null)
@Serializable data class ListRemoved(@SerialName("list_id") val listId: String, val seq: Long = 0)
@Serializable data class CalendarRemoved(@SerialName("calendar_id") val calendarId: String, val seq: Long = 0)
@Serializable data class PullResponse(
    val records: List<Rec> = emptyList(), @SerialName("list_removed") val listRemoved: List<ListRemoved> = emptyList(),
    @SerialName("next_cursor") val nextCursor: Long, @SerialName("has_more") val hasMore: Boolean = false,
    @SerialName("server_hlc") val serverHlc: String? = null,
    @SerialName("calendar_removed") val calendarRemoved: List<CalendarRemoved> = emptyList(),
)
@Serializable data class UserRef(val id: String, @SerialName("display_name") val displayName: String = "")
@Serializable data class MemberDto(@SerialName("user_id") val userId: String, @SerialName("display_name") val displayName: String = "", val role: String = "member")
@Serializable data class AddMember(@SerialName("user_id") val userId: String)
@Serializable data class ArchivePage(val records: List<Rec> = emptyList(), @SerialName("has_more") val hasMore: Boolean = false)
@Serializable data class NoteCollection(val id: String, val name: String, val role: String = "viewer")
@Serializable data class NoteNode(
    val id: String, @SerialName("collection_id") val collectionId: String, @SerialName("parent_id") val parentId: String? = null,
    val kind: String, val title: String = "",
)
@Serializable data class NotesTree(val collections: List<NoteCollection> = emptyList(), val nodes: List<NoteNode> = emptyList())
@Serializable data class Health(val version: String? = null)
@Serializable data class CalMemberDto(@SerialName("user_id") val userId: String, @SerialName("display_name") val displayName: String? = null, val role: String = "read")
@Serializable data class AddCalMember(@SerialName("user_id") val userId: String, val role: String)
@Serializable data class CalRoleBody(val role: String)
/** The secret ICS link of a calendar (D-093): the address itself only comes back when it is issued. */
@Serializable data class IcsFeed(
    val available: Boolean = false, val enabled: Boolean = false, val detail: String? = null,
    @SerialName("created_at") val createdAt: String? = null, @SerialName("fetched_at") val fetchedAt: String? = null,
    val url: String? = null, @SerialName("webcal_url") val webcalUrl: String? = null,
)
@Serializable data class IcsDetail(val detail: String)
@Serializable data class IcsBody(val ics: String)
@Serializable data class ImportCounts(val new: Int = 0, val changed: Int = 0, val same: Int = 0)
@Serializable data class ImportItem(
    val uid: String = "", @SerialName("recurrence_id") val recurrenceId: String? = null, val title: String = "", val start: String = "",
    @SerialName("start_tz") val startTz: String? = null, val rrule: String? = null, val status: String = "new",
)
@Serializable data class ImportWarning(val code: String = "", val message: String = "")
@Serializable data class ImportPreview(
    val counts: ImportCounts = ImportCounts(), val items: List<ImportItem> = emptyList(), val truncated: Boolean = false,
    val warnings: List<ImportWarning> = emptyList(),
)
@Serializable data class ImportResult(@SerialName("import_id") val importId: String? = null, val counts: ImportCounts = ImportCounts())

// calendars from outside (D-093, D-104) and attendees (D-091)
@Serializable data class NewCalendar(@SerialName("calendar_id") val calendarId: String)
// the server takes a missing name, not null: left out when there is none
@OptIn(kotlinx.serialization.ExperimentalSerializationApi::class)
@Serializable data class SubscribeBody(val url: String, @kotlinx.serialization.EncodeDefault(kotlinx.serialization.EncodeDefault.Mode.NEVER) val name: String? = null)
@Serializable data class Subscription(
    val url: String? = null, @SerialName("refresh_min") val refreshMin: Int = 60, @SerialName("refresh_min_min") val refreshMinMin: Int = 15,
    @SerialName("fetched_at") val fetchedAt: String? = null, val error: String? = null,
)
@Serializable data class RefreshBody(@SerialName("refresh_min") val refreshMin: Int)
@Serializable data class Region(val code: String, val name: String)
@Serializable data class RegionBody(val region: String)
/** App passwords for calendar apps (CalDAV server, D-105). The password itself comes only in [NewAppPassword]. */
@Serializable data class AppPassword(val id: String, val name: String, @SerialName("created_at") val createdAt: String, @SerialName("last_used_at") val lastUsedAt: String? = null)
@Serializable data class AppPasswords(val enabled: Boolean, val username: String, @SerialName("server_url") val serverUrl: String, val items: List<AppPassword> = emptyList())
@Serializable data class AppPasswordName(val name: String)
@Serializable data class NewAppPassword(val id: String, val name: String, val password: String, val username: String, @SerialName("server_url") val serverUrl: String)
@Serializable data class CalDavSignIn(val url: String, val username: String, val password: String)
@Serializable data class CalDavRemote(val url: String, val name: String = "", val color: String? = null, @SerialName("read_only") val readOnly: Boolean = false, val connected: Boolean = false)
@Serializable data class CalDavAccount(
    val id: String, val host: String = "", val username: String = "", val error: String? = null, val remote: List<CalDavRemote> = emptyList(),
)
@OptIn(kotlinx.serialization.ExperimentalSerializationApi::class)
@Serializable data class CalDavConnect(
    val url: String,
    @kotlinx.serialization.EncodeDefault(kotlinx.serialization.EncodeDefault.Mode.NEVER) val name: String? = null,
    @kotlinx.serialization.EncodeDefault(kotlinx.serialization.EncodeDefault.Mode.NEVER) val color: String? = null,
)
@Serializable data class CalDavPassword(val password: String)
@Serializable data class CalDavState(
    val host: String = "", @SerialName("account_id") val accountId: String? = null, val pending: Int = 0, val error: String? = null,
    @SerialName("synced_at") val syncedAt: String? = null,
)
@Serializable data class AttendeeDto(@SerialName("user_id") val userId: String, @SerialName("display_name") val displayName: String = "", val response: String = "needs_action")
@Serializable data class Attendees(val organizer: UserRefOrg? = null, @SerialName("can_edit") val canEdit: Boolean = false, val attendees: List<AttendeeDto> = emptyList())
/** Invitations by e-mail (D-107): whether the server can send them, the limits and today's count. */
@Serializable data class Invitations(
    val enabled: Boolean = false, @SerialName("guests_max") val guestsMax: Int = 50,
    @SerialName("daily_max") val dailyMax: Int = 100, @SerialName("used_today") val usedToday: Int = 0,
)
@Serializable data class UserRefOrg(@SerialName("user_id") val userId: String, @SerialName("display_name") val displayName: String = "")

// free time and booking pages (D-108); week hours by ISO weekday "1".."7", each a list of ["HH:MM", "HH:MM"]
typealias WeekHours = Map<String, List<List<String>>>
@Serializable data class Availability(
    val enabled: Boolean = false, val visibility: String = "nobody", @SerialName("calendar_ids") val calendarIds: List<String> = emptyList(),
    val hours: WeekHours = emptyMap(), val timezone: String? = null, @SerialName("free_busy_allowed") val freeBusyAllowed: Boolean = false,
)
@Serializable data class AvailabilityBody(
    val enabled: Boolean, val visibility: String, @SerialName("calendar_ids") val calendarIds: List<String>, val hours: WeekHours, val timezone: String,
)
@Serializable data class BookingInfo(val available: Boolean = false, @SerialName("types_max") val typesMax: Int = 50, @SerialName("hosts_max") val hostsMax: Int = 10)
@OptIn(kotlinx.serialization.ExperimentalSerializationApi::class)
@Serializable data class BookingQuestion(
    @kotlinx.serialization.EncodeDefault(kotlinx.serialization.EncodeDefault.Mode.NEVER) val id: String? = null,
    val label: String, val required: Boolean = false, val long: Boolean = false,
)
@Serializable data class BookingHost(@SerialName("user_id") val userId: String, val name: String = "", val status: String = "pending", @SerialName("calendar_id") val calendarId: String? = null)
@Serializable data class BookingType(
    val id: String, @SerialName("owner_id") val ownerId: String, @SerialName("owner_name") val ownerName: String = "", val mine: Boolean = false,
    val code: String = "", val url: String = "", val title: String = "", val description: String = "", @SerialName("duration_min") val durationMin: Int = 30,
    @SerialName("calendar_id") val calendarId: String? = null, @SerialName("location_kind") val locationKind: String = "none", val location: String? = null,
    @SerialName("hosts_mode") val hostsMode: String = "solo", val hours: WeekHours? = null, @SerialName("buffer_min") val bufferMin: Int = 0,
    @SerialName("notice_min") val noticeMin: Int = 0, @SerialName("horizon_days") val horizonDays: Int = 60, @SerialName("max_per_day") val maxPerDay: Int? = null,
    val approval: Boolean = false, @SerialName("guest_changes") val guestChanges: Boolean = true, @SerialName("change_notice_min") val changeNoticeMin: Int = 1440,
    val questions: List<BookingQuestion> = emptyList(), val enabled: Boolean = true, val hosts: List<BookingHost> = emptyList(), val usable: Boolean = false,
)
/** What the type editor sends; [timezone] only when creating (the server makes free-time settings with it if there are none). */
@OptIn(kotlinx.serialization.ExperimentalSerializationApi::class)
@Serializable data class BookingTypeBody(
    val title: String, val description: String, @SerialName("duration_min") val durationMin: Int, @SerialName("calendar_id") val calendarId: String,
    @SerialName("location_kind") val locationKind: String, val location: String?, @SerialName("hosts_mode") val hostsMode: String, val hosts: List<String>,
    val hours: WeekHours?, @SerialName("buffer_min") val bufferMin: Int, @SerialName("notice_min") val noticeMin: Int, @SerialName("horizon_days") val horizonDays: Int,
    @SerialName("max_per_day") val maxPerDay: Int?, val approval: Boolean, @SerialName("guest_changes") val guestChanges: Boolean,
    @SerialName("change_notice_min") val changeNoticeMin: Int, val questions: List<BookingQuestion>, val enabled: Boolean,
    @kotlinx.serialization.EncodeDefault(kotlinx.serialization.EncodeDefault.Mode.NEVER) val timezone: String? = null,
)
@OptIn(kotlinx.serialization.ExperimentalSerializationApi::class)
@Serializable data class HostAnswer(val accept: Boolean, @kotlinx.serialization.EncodeDefault(kotlinx.serialization.EncodeDefault.Mode.NEVER) @SerialName("calendar_id") val calendarId: String? = null)
@Serializable data class BookingAnswer(val label: String = "", val answer: String = "")
@Serializable data class Booking(
    val id: String, @SerialName("type_id") val typeId: String, @SerialName("type_title") val typeTitle: String = "", @SerialName("host_id") val hostId: String = "",
    @SerialName("event_id") val eventId: String? = null, val status: String = "pending", val start: String, val end: String,
    @SerialName("guest_name") val guestName: String = "", @SerialName("guest_email") val guestEmail: String = "", @SerialName("guest_tz") val guestTz: String = "",
    val answers: List<BookingAnswer> = emptyList(), @SerialName("created_at") val createdAt: String = "",
)
@OptIn(kotlinx.serialization.ExperimentalSerializationApi::class)
@Serializable data class FreeBusyBody(
    @SerialName("user_ids") val userIds: List<String>, val from: String, val to: String,
    @kotlinx.serialization.EncodeDefault(kotlinx.serialization.EncodeDefault.Mode.NEVER) @SerialName("exclude_event_id") val excludeEventId: String? = null,
)
@Serializable data class BusyBlock(val start: String, val end: String)
@Serializable data class FreeBusyUser(@SerialName("user_id") val userId: String, val known: Boolean = false, val busy: List<BusyBlock> = emptyList())
@Serializable data class FreeBusy(val users: List<FreeBusyUser> = emptyList())

interface RemioApi {
    @GET("health") suspend fun health(): Health
    @GET("notes/tree") suspend fun notesTree(): NotesTree
    @GET("auth/config") suspend fun config(): AuthConfig
    @POST("auth/token") suspend fun token(@Body b: TokenRequest): TokenResponse
    @POST("auth/logout") suspend fun logout()
    @POST("auth/login") suspend fun login(@Body b: LoginRequest): TokenResponse
    @POST("auth/register") suspend fun register(@Body b: RegisterRequest): RegisterResponse
    @POST("auth/password/forgot") suspend fun forgotPassword(@Body b: EmailRequest): ForgotResponse
    @POST("auth/verify/resend") suspend fun resendVerification(@Body b: EmailRequest)
    @POST("me/password") suspend fun changePassword(@Body b: PasswordChange)
    /** Deletes the account (D-069). `{"password": …}` for an account with a password, `{}` without one: the server takes no null. */
    @HTTP(method = "DELETE", path = "me", hasBody = true) suspend fun deleteAccount(@Body b: Map<String, String>)
    @GET("me/app-passwords") suspend fun appPasswords(): AppPasswords
    @POST("me/app-passwords") suspend fun createAppPassword(@Body b: AppPasswordName): NewAppPassword
    @DELETE("me/app-passwords/{id}") suspend fun revokeAppPassword(@Path("id") id: String)
    @GET("me") suspend fun me(): Me
    @PUT("me/devices/{id}/push-token") suspend fun pushToken(@Path("id") deviceId: String, @Body b: PushToken)
    @GET("me/push/vapid") suspend fun vapid(): VapidKey
    @retrofit2.http.PATCH("me") suspend fun patchPrefs(@Body p: Prefs): Me
    @GET("users/search") suspend fun searchUsers(@Query("q") q: String): List<UserRef>
    @GET("lists/{id}/members") suspend fun members(@Path("id") listId: String): List<MemberDto>
    @POST("lists/{id}/members") suspend fun addMember(@Path("id") listId: String, @Body b: AddMember)
    @DELETE("lists/{id}/members/{userId}") suspend fun removeMember(@Path("id") listId: String, @Path("userId") userId: String)
    @GET("archive") suspend fun archive(@Query("before") before: String?, @Query("limit") limit: Int = 50): ArchivePage
    @PUT("attachments/{id}") suspend fun upload(@Path("id") id: String, @Body body: okhttp3.RequestBody)
    @Streaming @GET("attachments/{id}") suspend fun download(@Path("id") id: String): okhttp3.ResponseBody
    @GET("sync/pull") suspend fun pull(@Query("cursor") cursor: Long, @Query("limit") limit: Int = 500, @Query("modules") modules: String? = null): PullResponse
    @POST("sync/push") suspend fun push(@Body b: PushRequest): PushResponse

    // calendars: sharing, the ICS link and import (D-091, D-093)
    @GET("calendars/{id}/members") suspend fun calMembers(@Path("id") id: String): List<CalMemberDto>
    @POST("calendars/{id}/members") suspend fun addCalMember(@Path("id") id: String, @Body b: AddCalMember)
    @retrofit2.http.PATCH("calendars/{id}/members/{userId}") suspend fun setCalRole(@Path("id") id: String, @Path("userId") userId: String, @Body b: CalRoleBody)
    @DELETE("calendars/{id}/members/{userId}") suspend fun removeCalMember(@Path("id") id: String, @Path("userId") userId: String)
    @GET("calendars/{id}/ics") suspend fun icsFeed(@Path("id") id: String): IcsFeed
    @POST("calendars/{id}/ics") suspend fun issueIcs(@Path("id") id: String, @Body b: IcsDetail): IcsFeed
    @retrofit2.http.PATCH("calendars/{id}/ics") suspend fun patchIcs(@Path("id") id: String, @Body b: IcsDetail): IcsFeed
    @DELETE("calendars/{id}/ics") suspend fun deleteIcs(@Path("id") id: String)
    @POST("calendars/{id}/import/preview") suspend fun importPreview(@Path("id") id: String, @Body b: IcsBody): ImportPreview
    @POST("calendars/{id}/import") suspend fun importIcs(@Path("id") id: String, @Body b: IcsBody): ImportResult
    @POST("calendars/{id}/import/{importId}/undo") suspend fun undoImport(@Path("id") id: String, @Path("importId") importId: String)

    // calendars from outside: subscriptions, holidays, CalDAV (D-093, D-104); attendees (D-091)
    @POST("calendars/subscriptions") suspend fun subscribe(@Body b: SubscribeBody): NewCalendar
    @GET("calendars/{id}/subscription") suspend fun subscription(@Path("id") id: String): Subscription
    @retrofit2.http.PATCH("calendars/{id}/subscription") suspend fun setSubscription(@Path("id") id: String, @Body b: RefreshBody): Subscription
    @POST("calendars/{id}/subscription/refresh") suspend fun refreshSubscription(@Path("id") id: String): Subscription
    @GET("calendars/holidays/regions") suspend fun holidayRegions(): List<Region>
    @POST("calendars/holidays") suspend fun addHolidays(@Body b: RegionBody): NewCalendar
    @GET("calendars/caldav/accounts") suspend fun caldavAccounts(): List<CalDavAccount>
    @POST("calendars/caldav/accounts") suspend fun caldavSignIn(@Body b: CalDavSignIn): CalDavAccount
    @GET("calendars/caldav/accounts/{id}/remote") suspend fun caldavRemote(@Path("id") id: String): List<CalDavRemote>
    @POST("calendars/caldav/accounts/{id}/calendars") suspend fun caldavConnect(@Path("id") id: String, @Body b: CalDavConnect): NewCalendar
    @retrofit2.http.PATCH("calendars/caldav/accounts/{id}") suspend fun caldavPassword(@Path("id") id: String, @Body b: CalDavPassword)
    @DELETE("calendars/caldav/accounts/{id}") suspend fun caldavDisconnect(@Path("id") id: String)
    @GET("calendars/{id}/caldav") suspend fun caldavState(@Path("id") id: String): CalDavState
    @POST("calendars/{id}/caldav/sync") suspend fun caldavSync(@Path("id") id: String)
    @GET("calendar/invitations") suspend fun invitations(): Invitations
    @GET("calendars/{id}/events/{eventId}/attendees") suspend fun attendees(@Path("id") id: String, @Path("eventId") eventId: String): Attendees
    // free time and booking pages (D-108)
    @GET("calendar/availability") suspend fun availability(): Availability
    @retrofit2.http.PUT("calendar/availability") suspend fun setAvailability(@Body b: AvailabilityBody): Availability
    @POST("calendar/freebusy") suspend fun freeBusy(@Body b: FreeBusyBody): FreeBusy
    @GET("booking") suspend fun bookingInfo(): BookingInfo
    @GET("booking/types") suspend fun bookingTypes(): List<BookingType>
    @POST("booking/types") suspend fun createBookingType(@Body b: BookingTypeBody): BookingType
    @retrofit2.http.PATCH("booking/types/{id}") suspend fun patchBookingType(@Path("id") id: String, @Body b: BookingTypeBody): BookingType
    @DELETE("booking/types/{id}") suspend fun deleteBookingType(@Path("id") id: String)
    @POST("booking/types/{id}/code") suspend fun newBookingCode(@Path("id") id: String): BookingType
    @POST("booking/types/{id}/answer") suspend fun answerHost(@Path("id") id: String, @Body b: HostAnswer): BookingType
    @GET("bookings") suspend fun bookings(@retrofit2.http.Query("scope") scope: String): List<Booking>
    @POST("bookings/{id}/{action}") suspend fun decideBooking(@Path("id") id: String, @Path("action") action: String)
}

/** The `code` of an API error response (`invalid_credentials`, `email_taken`...), or null for a network failure. */
fun apiErrorCode(e: Throwable): String? = (e as? retrofit2.HttpException)?.let { h ->
    if (h.code() == 429) "rate" else runCatching { RemioJson.decodeFromString(ApiError.serializer(), h.response()?.errorBody()?.string().orEmpty()).code }.getOrDefault("error")
}

interface TokenStore {
    var access: String?
    var refresh: String?

    /** Both at once: a rotated refresh token must never be stored without its access token or the other way round (a crash in between revokes the device). */
    fun update(access: String?, refresh: String?) { this.access = access; this.refresh = refresh }
}

val RemioJson = Json { ignoreUnknownKeys = true; encodeDefaults = true; explicitNulls = true }

/** Only HTTPS is allowed (D-022). The base is the server address plus `/api/v1/`. */
fun normalizeServerUrl(input: String): String? {
    val s = input.trim().trimEnd('/')
    return if (s.startsWith("https://") && s.length > "https://".length && !s.contains(' ')) s else null
}

/** The REST service plus the authenticated client it uses, for streams that Retrofit does not cover (SSE). */
class Connection(val api: RemioApi, val client: OkHttpClient, val base: String)

object ApiFactory {
    fun create(serverUrl: String, tokens: TokenStore, onAuthLost: () -> Unit, extra: OkHttpClient.Builder.() -> Unit = {}): RemioApi =
        connect(serverUrl, tokens, onAuthLost, extra).api

    fun connect(serverUrl: String, tokens: TokenStore, onAuthLost: () -> Unit, extra: OkHttpClient.Builder.() -> Unit = {}): Connection {
        val base = "$serverUrl/api/v1/"
        val media = "application/json".toMediaType()
        val bare = OkHttpClient.Builder().connectTimeout(15, TimeUnit.SECONDS).readTimeout(30, TimeUnit.SECONDS).apply(extra).build()
        val auth = Authenticator { _: Route?, resp: Response -> refreshOrNull(resp, bare, base, tokens, onAuthLost) }
        val client = bare.newBuilder()
            .addInterceptor { chain ->
                val t = tokens.access
                chain.proceed(if (t == null) chain.request() else chain.request().newBuilder().header("Authorization", "Bearer $t").build())
            }
            .authenticator(auth)
            .build()
        return Connection(Retrofit.Builder().baseUrl(base).client(client).addConverterFactory(RemioJson.asConverterFactory(media)).build().create(RemioApi::class.java), client, base)
    }

    private val lock = Any()

    /** One refresh at a time: a second use of the rotated refresh token would revoke the device (SERVER.md). */
    private fun refreshOrNull(resp: Response, bare: OkHttpClient, base: String, tokens: TokenStore, onAuthLost: () -> Unit): Request? {
        if (resp.request.url.encodedPath.contains("/auth/")) return null
        if (resp.priorResponse != null) return null // already retried once
        synchronized(lock) {
            val sent = resp.request.header("Authorization")?.removePrefix("Bearer ")
            val current = tokens.access
            if (current != null && current != sent) return resp.request.newBuilder().header("Authorization", "Bearer $current").build()
            val rt = tokens.refresh ?: run { onAuthLost(); return null }
            val body = RemioJson.encodeToString(RefreshRequest.serializer(), RefreshRequest(rt)).toRequestBody("application/json".toMediaType())
            val r = try { bare.newCall(Request.Builder().url("${base}auth/refresh").post(body).build()).execute() } catch (_: java.io.IOException) { return null }
            r.use {
                // only a refusal of the token itself ends the session; a 429, a proxy error or a bad body just fails this request
                if (it.code in setOf(400, 401, 403)) { tokens.update(null, null); onAuthLost(); return null }
                if (!it.isSuccessful) return null
                val t = runCatching { RemioJson.decodeFromString(TokenResponse.serializer(), it.body.string()) }.getOrNull() ?: return null
                tokens.update(t.accessToken, t.refreshToken)
                return resp.request.newBuilder().header("Authorization", "Bearer ${t.accessToken}").build()
            }
        }
    }
}
