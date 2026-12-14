package expo.modules.pkweb

import org.json.JSONObject

/**
 * Cast v2 wire format: a 4-byte big-endian length, then a `CastMessage`
 * protobuf whose only fields used here are strings (2 source, 3 destination,
 * 4 namespace, 6 payload) and varints (1 protocol version, 5 payload type).
 */
internal object CastProto {
  const val CONNECTION_NS = "urn:x-cast:com.google.cast.tp.connection"
  const val HEARTBEAT_NS = "urn:x-cast:com.google.cast.tp.heartbeat"
  const val RECEIVER_NS = "urn:x-cast:com.google.cast.receiver"
  const val MEDIA_NS = "urn:x-cast:com.google.cast.media"

  class Message(val source: String, val destination: String, val namespace: String, val payload: String)

  fun encode(namespace: String, payload: String, source: String = "sender-0", destination: String = "receiver-0"): ByteArray {
    val body = varintField(1, 0) + stringField(2, source) + stringField(3, destination) +
      stringField(4, namespace) + varintField(5, 0) + stringField(6, payload)
    val length = body.size
    return byteArrayOf((length ushr 24).toByte(), (length ushr 16).toByte(), (length ushr 8).toByte(), length.toByte()) + body
  }

  /** The length prefix of the next frame, or -1 when fewer than 4 bytes are available. */
  fun frameLength(header: ByteArray): Int {
    if (header.size < 4) return -1
    return ((header[0].toInt() and 0xff) shl 24) or ((header[1].toInt() and 0xff) shl 16) or
      ((header[2].toInt() and 0xff) shl 8) or (header[3].toInt() and 0xff)
  }

  fun decode(body: ByteArray): Message? {
    var source = ""
    var destination = ""
    var namespace = ""
    var payload = ""
    var index = 0
    fun readVarint(): Long {
      var result = 0L
      var shift = 0
      while (true) {
        if (index >= body.size) throw IllegalArgumentException("truncated varint")
        val byte = body[index++].toInt()
        result = result or ((byte and 0x7f).toLong() shl shift)
        if (byte and 0x80 == 0) return result
        shift += 7
      }
    }
    try {
      while (index < body.size) {
        val tag = readVarint()
        val field = (tag ushr 3).toInt()
        when ((tag and 7).toInt()) {
          0 -> readVarint()
          1 -> { index += 8 }
          5 -> { index += 4 }
          2 -> {
            val length = readVarint().toInt()
            if (length < 0 || index + length > body.size) throw IllegalArgumentException("truncated string")
            val text = String(body, index, length, Charsets.UTF_8)
            index += length
            when (field) {
              2 -> source = text
              3 -> destination = text
              4 -> namespace = text
              6 -> payload = text
            }
          }
          else -> return null
        }
      }
    } catch (_: IllegalArgumentException) {
      return null
    } catch (_: IndexOutOfBoundsException) {
      return null
    }
    return Message(source, destination, namespace, payload)
  }

  fun json(type: String, requestId: Int, vararg fields: Pair<String, Any>): String {
    val json = JSONObject()
    json.put("type", type)
    json.put("requestId", requestId)
    for ((key, value) in fields) json.put(key, value)
    return json.toString()
  }

  private fun varint(value: Long): ByteArray {
    var remaining = value
    val out = java.io.ByteArrayOutputStream()
    while (remaining and 0x7fL.inv() != 0L) {
      out.write(((remaining and 0x7f) or 0x80).toInt())
      remaining = remaining ushr 7
    }
    out.write(remaining.toInt())
    return out.toByteArray()
  }

  private fun varintField(number: Int, value: Long): ByteArray = varint((number.toLong() shl 3) or 0L) + varint(value)

  private fun stringField(number: Int, value: String): ByteArray {
    val bytes = value.toByteArray(Charsets.UTF_8)
    return varint((number.toLong() shl 3) or 2L) + varint(bytes.size.toLong()) + bytes
  }
}
