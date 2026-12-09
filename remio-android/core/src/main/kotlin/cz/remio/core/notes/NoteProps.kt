package cz.remio.core.notes

import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.contentOrNull
import kotlinx.serialization.json.doubleOrNull
import uniffi.yrs_bridge.YrsDoc

/** Values of a note's properties: the Yjs map `props`, key = definition id (D-062). A key without a value is a row shown empty. */
class NoteProps(private val doc: YrsDoc) {
    fun values(): Map<String, JsonElement> = (Json.parseToJsonElement(doc.mapJson("props")) as JsonObject)

    /** Empty strings and lists are stored as null, like on the web. */
    fun set(id: String, v: JsonElement?) {
        val empty = v == null || v is JsonNull || (v is JsonPrimitive && v.isString && v.content.isEmpty()) || (v is JsonArray && v.isEmpty())
        doc.mapSet("props", id, if (empty) "null" else v.toString())
    }
    fun drop(id: String) = doc.mapRemove("props", id)

    /** Gives a new note the defaults of its properties (without touching keys that exist). */
    fun applyDefaults(defs: List<PropDef>, me: String, today: String) {
        val have = values().keys
        for (d in defs) {
            val dv = d.defaultValue
            if (dv == null || dv is JsonNull || d.id in have) continue
            set(d.id, resolveDefault(dv, me, today))
        }
    }
}

/** `@today` and `@author` are resolved when a note is made. */
fun resolveDefault(v: JsonElement, me: String, today: String): JsonElement = when ((v as? JsonPrimitive)?.takeIf { it.isString }?.content) {
    "@today" -> JsonPrimitive(today)
    "@author" -> JsonPrimitive(me)
    else -> v
}

/** What an editor shows for a stored value; anything that does not fit the type reads as empty. */
fun shapeText(v: JsonElement?): String = (v as? JsonPrimitive)?.takeIf { it.isString }?.content ?: ""
fun shapeNumber(v: JsonElement?): Double? = (v as? JsonPrimitive)?.takeIf { !it.isString }?.doubleOrNull?.takeIf { it.isFinite() }
fun shapeChecked(v: JsonElement?): Boolean = (v as? JsonPrimitive)?.takeIf { !it.isString }?.booleanOrNull == true
fun shapeMulti(v: JsonElement?): List<String> = (v as? JsonArray)?.mapNotNull { (it as? JsonPrimitive)?.takeIf { p -> p.isString }?.contentOrNull }.orEmpty()
