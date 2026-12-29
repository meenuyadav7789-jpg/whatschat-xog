package com.whatschat.app

import android.Manifest
import android.app.Activity
import android.content.ClipData
import android.content.ContentValues
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.Matrix
import android.location.Location
import android.location.LocationManager
import android.media.AudioManager
import android.media.ExifInterface
import android.media.MediaMetadataRetriever
import android.media.MediaPlayer
import android.media.MediaRecorder
import android.media.PlaybackParams
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.provider.ContactsContract
import android.provider.MediaStore
import android.provider.OpenableColumns
import android.util.Base64
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import androidx.core.content.FileProvider
import io.flutter.embedding.android.FlutterFragmentActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel
import java.io.ByteArrayOutputStream
import java.io.File
import java.io.FileOutputStream
import java.io.RandomAccessFile
import java.security.MessageDigest

class MainActivity : FlutterFragmentActivity() {
    private val authChannelName = "com.whatschat.app/auth"
    private val mediaChannelName = "com.whatschat.app/media"
    private val audioChannelName = "com.whatschat.app/audio"

    private var authChannel: MethodChannel? = null
    private var pendingAuth: Map<String, String>? = null

    private var pendingMediaResult: MethodChannel.Result? = null
    private var pendingContactsResult: MethodChannel.Result? = null
    private var pendingLocationResult: MethodChannel.Result? = null
    private var pendingVoicePermResult: MethodChannel.Result? = null

    private var pendingMaxDim: Int = 960
    private var pendingMaxChars: Int = 400000
    private var pendingMaxBytes: Long = 20L * 1024L * 1024L

    // Real Voice Recording & Playback state
    private var mediaRecorder: MediaRecorder? = null
    private var activeVoiceFile: File? = null
    private var voiceRecStartMs: Long = 0L
    private val voicePeaks = ArrayList<Double>()

    private var mediaPlayer: MediaPlayer? = null
    private var currentSpeed: Float = 1.0f

    companion object {
        private const val REQ_PICK_IMAGE_MULTI = 1001
        private const val REQ_CAMERA_X = 1002
        private const val REQ_PICK_VIDEO_MULTI = 1003
        private const val REQ_PICK_DOCS_MULTI = 1004
        private const val REQ_READ_CONTACTS = 1005
        private const val REQ_RECORD_AUDIO = 1006
        private const val REQ_LOCATION = 1007
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        handleAuthIntent(intent)
    }

    override fun onNewIntent(intent: Intent) {
        super.onNewIntent(intent)
        setIntent(intent)
        handleAuthIntent(intent)
    }

    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)

        val aChannel = MethodChannel(flutterEngine.dartExecutor.binaryMessenger, authChannelName)
        authChannel = aChannel
        aChannel.setMethodCallHandler { call, result ->
            when (call.method) {
                "openBrowserAuth" -> {
                    val url = call.argument<String>("url")
                    if (url.isNullOrEmpty()) {
                        result.error("INVALID_URL", "Missing auth URL", null)
                    } else {
                        try {
                            val browserIntent = Intent(Intent.ACTION_VIEW, Uri.parse(url))
                            browserIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                            startActivity(browserIntent)
                            result.success(true)
                        } catch (e: Exception) {
                            result.error("LAUNCH_FAILED", e.message, null)
                        }
                    }
                }
                "consumePendingAuth" -> {
                    val data = pendingAuth
                    pendingAuth = null
                    result.success(data)
                }
                else -> result.notImplemented()
            }
        }

        val mChannel = MethodChannel(flutterEngine.dartExecutor.binaryMessenger, mediaChannelName)
        mChannel.setMethodCallHandler { call, result ->
            when (call.method) {
                "openCameraScreen" -> {
                    if (pendingMediaResult != null) {
                        result.error("BUSY", "Another picker is active", null)
                        return@setMethodCallHandler
                    }
                    val videoMode = call.argument<Boolean>("videoMode") ?: false
                    pendingMaxDim = call.argument<Int>("maxDim") ?: 960
                    pendingMaxChars = call.argument<Int>("maxChars") ?: 400000
                    pendingMaxBytes = (call.argument<Number>("maxBytes")?.toLong()) ?: (20L * 1024L * 1024L)
                    pendingMediaResult = result
                    val camIntent = Intent(this, CameraCaptureActivity::class.java).apply {
                        putExtra("videoMode", videoMode)
                    }
                    startActivityForResult(camIntent, REQ_CAMERA_X)
                }
                "pickImage" -> {
                    if (pendingMediaResult != null) {
                        result.error("BUSY", "Another picker is active", null)
                        return@setMethodCallHandler
                    }
                    val source = call.argument<String>("source") ?: "gallery"
                    pendingMaxDim = call.argument<Int>("maxDim") ?: 960
                    pendingMaxChars = call.argument<Int>("maxChars") ?: 400000
                    pendingMediaResult = result
                    if (source == "camera") {
                        val camIntent = Intent(this, CameraCaptureActivity::class.java).apply {
                            putExtra("videoMode", false)
                        }
                        startActivityForResult(camIntent, REQ_CAMERA_X)
                    } else {
                        val pickIntent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
                            type = "image/*"
                            putExtra(Intent.EXTRA_ALLOW_MULTIPLE, call.argument<Boolean>("multiple") ?: false)
                            addCategory(Intent.CATEGORY_OPENABLE)
                        }
                        startActivityForResult(Intent.createChooser(pickIntent, "Select Photo(s)"), REQ_PICK_IMAGE_MULTI)
                    }
                }
                "pickVideo" -> {
                    if (pendingMediaResult != null) {
                        result.error("BUSY", "Another picker is active", null)
                        return@setMethodCallHandler
                    }
                    val source = call.argument<String>("source") ?: "gallery"
                    pendingMaxBytes = (call.argument<Number>("maxBytes")?.toLong()) ?: (20L * 1024L * 1024L)
                    pendingMediaResult = result
                    if (source == "camera") {
                        val camIntent = Intent(this, CameraCaptureActivity::class.java).apply {
                            putExtra("videoMode", true)
                        }
                        startActivityForResult(camIntent, REQ_CAMERA_X)
                    } else {
                        val pickIntent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
                            type = "video/*"
                            putExtra(Intent.EXTRA_ALLOW_MULTIPLE, call.argument<Boolean>("multiple") ?: false)
                            addCategory(Intent.CATEGORY_OPENABLE)
                        }
                        startActivityForResult(Intent.createChooser(pickIntent, "Select Video(s)"), REQ_PICK_VIDEO_MULTI)
                    }
                }
                "pickDocuments" -> {
                    if (pendingMediaResult != null) {
                        result.error("BUSY", "Another picker is active", null)
                        return@setMethodCallHandler
                    }
                    pendingMaxBytes = (call.argument<Number>("maxBytes")?.toLong()) ?: (20L * 1024L * 1024L)
                    pendingMediaResult = result
                    val mimeTypes = arrayOf(
                        "application/pdf",
                        "application/msword",
                        "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
                        "application/vnd.ms-powerpoint",
                        "application/vnd.openxmlformats-officedocument.presentationml.presentation",
                        "application/vnd.ms-excel",
                        "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                        "text/plain",
                        "application/zip",
                        "application/x-zip-compressed"
                    )
                    val docIntent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
                        type = "*/*"
                        putExtra(Intent.EXTRA_MIME_TYPES, mimeTypes)
                        putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true)
                        addCategory(Intent.CATEGORY_OPENABLE)
                    }
                    startActivityForResult(Intent.createChooser(docIntent, "Select Document(s)"), REQ_PICK_DOCS_MULTI)
                }
                "readFileChunk" -> {
                    val filePath = call.argument<String>("filePath") ?: ""
                    val offset = (call.argument<Number>("offset")?.toLong()) ?: 0L
                    val length = call.argument<Int>("length") ?: (330 * 1024)
                    Thread {
                        try {
                            val file = File(filePath)
                            val raf = RandomAccessFile(file, "r")
                            raf.use { r ->
                                r.seek(offset)
                                val toRead = minOf(length.toLong(), maxOf(0L, r.length() - offset)).toInt()
                                val buf = ByteArray(toRead)
                                r.readFully(buf)
                                val b64 = Base64.encodeToString(buf, Base64.NO_WRAP)
                                runOnUiThread { result.success(b64) }
                            }
                        } catch (e: Exception) {
                            runOnUiThread { result.error("CHUNK_READ_ERR", e.message, null) }
                        }
                    }.start()
                }
                "appendBase64ChunkToFile" -> {
                    val filePath = call.argument<String>("filePath") ?: ""
                    val b64 = call.argument<String>("b64") ?: ""
                    val append = call.argument<Boolean>("append") ?: true
                    Thread {
                        try {
                            val bytes = Base64.decode(b64, Base64.DEFAULT)
                            FileOutputStream(File(filePath), append).use { it.write(bytes) }
                            runOnUiThread { result.success(true) }
                        } catch (e: Exception) {
                            runOnUiThread { result.error("CHUNK_WRITE_ERR", e.message, null) }
                        }
                    }.start()
                }
                "openDocumentFile" -> {
                    val filePath = call.argument<String>("filePath") ?: ""
                    val mimeType = call.argument<String>("mimeType") ?: "application/octet-stream"
                    try {
                        val file = File(filePath)
                        val uri = FileProvider.getUriForFile(this, "${packageName}.fileprovider", file)
                        val viewIntent = Intent(Intent.ACTION_VIEW).apply {
                            setDataAndType(uri, mimeType)
                            addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_ACTIVITY_NEW_TASK)
                        }
                        startActivity(Intent.createChooser(viewIntent, "Open Document"))
                        result.success(true)
                    } catch (e: Exception) {
                        result.error("OPEN_DOC_ERR", e.message, null)
                    }
                }
                "playVideoFile" -> {
                    val filePath = call.argument<String>("filePath")
                    val title = call.argument<String>("title") ?: "Video"
                    if (filePath.isNullOrEmpty()) {
                        result.error("INVALID_PATH", "Missing video path", null)
                    } else {
                        val intent = Intent(this, VideoPlayerActivity::class.java).apply {
                            putExtra("videoPath", filePath)
                            putExtra("title", title)
                        }
                        startActivity(intent)
                        result.success(true)
                    }
                }
                "saveToDownloads" -> {
                    val filePath = call.argument<String>("filePath")
                    val dataUrl = call.argument<String>("dataUrl")
                    val fileName = call.argument<String>("fileName") ?: "xog_media_${System.currentTimeMillis()}"
                    val mimeType = call.argument<String>("mimeType") ?: "application/octet-stream"
                    Thread {
                        try {
                            val saved = saveFileToDownloads(filePath, dataUrl, fileName, mimeType)
                            runOnUiThread { result.success(saved) }
                        } catch (e: Exception) {
                            runOnUiThread { result.error("SAVE_FAILED", e.message, null) }
                        }
                    }.start()
                }
                "getCurrentLocation" -> {
                    val fine = ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED
                    val coarse = ContextCompat.checkSelfPermission(this, Manifest.permission.ACCESS_COARSE_LOCATION) == PackageManager.PERMISSION_GRANTED
                    if (fine || coarse) {
                        result.success(readBestLastLocation())
                    } else {
                        if (pendingLocationResult != null) {
                            result.error("BUSY", "Location permission prompt active", null)
                            return@setMethodCallHandler
                        }
                        pendingLocationResult = result
                        ActivityCompat.requestPermissions(
                            this,
                            arrayOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION),
                            REQ_LOCATION
                        )
                    }
                }
                "getPhoneContacts" -> {
                    val askPermission = call.argument<Boolean>("askPermission") ?: true
                    val granted = ContextCompat.checkSelfPermission(this, Manifest.permission.READ_CONTACTS) == PackageManager.PERMISSION_GRANTED
                    if (granted) {
                        Thread {
                            try {
                                val list = readDeviceContacts()
                                runOnUiThread { result.success(list) }
                            } catch (e: Exception) {
                                runOnUiThread { result.error("CONTACTS_ERROR", e.message, null) }
                            }
                        }.start()
                    } else if (askPermission) {
                        if (pendingContactsResult != null) {
                            result.error("BUSY", "Permission prompt active", null)
                            return@setMethodCallHandler
                        }
                        pendingContactsResult = result
                        ActivityCompat.requestPermissions(this, arrayOf(Manifest.permission.READ_CONTACTS), REQ_READ_CONTACTS)
                    } else {
                        result.error("PERMISSION_DENIED", "Contacts permission not granted", null)
                    }
                }
                "computePhoneHash" -> {
                    val raw = call.argument<String>("phone") ?: ""
                    result.success(hashPhoneNumber(raw))
                }
                "shareText" -> {
                    val text = call.argument<String>("text") ?: ""
                    val subject = call.argument<String>("subject") ?: "WhatsChat XOG"
                    val sendIntent = Intent(Intent.ACTION_SEND).apply {
                        type = "text/plain"
                        putExtra(Intent.EXTRA_SUBJECT, subject)
                        putExtra(Intent.EXTRA_TEXT, text)
                    }
                    startActivity(Intent.createChooser(sendIntent, "Share via XOG"))
                    result.success(true)
                }
                "setCallAudioRoute" -> {
                    val speaker = call.argument<Boolean>("speaker") ?: false
                    val muted = call.argument<Boolean>("muted") ?: false
                    try {
                        val am = getSystemService(Context.AUDIO_SERVICE) as AudioManager
                        am.mode = AudioManager.MODE_IN_COMMUNICATION
                        am.isSpeakerphoneOn = speaker
                        am.isMicrophoneMute = muted
                        result.success(true)
                    } catch (e: Exception) {
                        result.error("AUDIO_ROUTE_ERR", e.message, null)
                    }
                }
                else -> result.notImplemented()
            }
        }

        val audioChannel = MethodChannel(flutterEngine.dartExecutor.binaryMessenger, audioChannelName)
        audioChannel.setMethodCallHandler { call, result ->
            when (call.method) {
                "startVoiceRecord" -> {
                    val ok = ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED
                    if (!ok) {
                        pendingVoicePermResult = result
                        ActivityCompat.requestPermissions(this, arrayOf(Manifest.permission.RECORD_AUDIO), REQ_RECORD_AUDIO)
                        return@setMethodCallHandler
                    }
                    startRealVoiceRecorder(result)
                }
                "getVoiceAmplitude" -> {
                    val amp = try {
                        val raw = (mediaRecorder?.maxAmplitude ?: 0) / 32767.0
                        val clamped = raw.coerceIn(0.12, 1.0)
                        if (voicePeaks.size < 40) voicePeaks.add(clamped)
                        clamped
                    } catch (_: Exception) {
                        0.2
                    }
                    result.success(amp)
                }
                "stopVoiceRecord" -> {
                    try {
                        mediaRecorder?.stop()
                        mediaRecorder?.release()
                    } catch (_: Exception) {}
                    mediaRecorder = null
                    val f = activeVoiceFile
                    activeVoiceFile = null
                    val durMs = (System.currentTimeMillis() - voiceRecStartMs).coerceAtLeast(500L)
                    if (f != null && f.exists()) {
                        result.success(
                            mapOf(
                                "filePath" to f.absolutePath,
                                "durationMs" to durMs,
                                "sizeBytes" to f.length(),
                                "mimeType" to "audio/mp4",
                                "peaks" to voicePeaks.toList()
                            )
                        )
                    } else {
                        result.success(null)
                    }
                }
                "cancelVoiceRecord" -> {
                    try {
                        mediaRecorder?.stop()
                        mediaRecorder?.release()
                    } catch (_: Exception) {}
                    mediaRecorder = null
                    activeVoiceFile?.delete()
                    activeVoiceFile = null
                    result.success(true)
                }
                "playAudioFile" -> {
                    val filePath = call.argument<String>("filePath") ?: ""
                    val speed = (call.argument<Double>("speed") ?: 1.0).toFloat()
                    currentSpeed = speed
                    try {
                        mediaPlayer?.release()
                        val mp = MediaPlayer().apply {
                            setDataSource(filePath)
                            prepare()
                            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                                playbackParams = PlaybackParams().setSpeed(speed)
                            }
                            start()
                        }
                        mediaPlayer = mp
                        result.success(mapOf("durationMs" to mp.duration))
                    } catch (e: Exception) {
                        result.error("AUDIO_PLAY_ERR", e.message, null)
                    }
                }
                "pauseAudioFile" -> {
                    try {
                        mediaPlayer?.pause()
                    } catch (_: Exception) {}
                    result.success(true)
                }
                "seekAudioFile" -> {
                    val posMs = call.argument<Int>("posMs") ?: 0
                    try {
                        mediaPlayer?.seekTo(posMs)
                    } catch (_: Exception) {}
                    result.success(true)
                }
                "setAudioSpeed" -> {
                    val speed = (call.argument<Double>("speed") ?: 1.0).toFloat()
                    currentSpeed = speed
                    try {
                        val mp = mediaPlayer
                        if (mp != null && Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                            mp.playbackParams = PlaybackParams().setSpeed(speed)
                        }
                    } catch (_: Exception) {}
                    result.success(true)
                }
                "getAudioPosition" -> {
                    val mp = mediaPlayer
                    val pos = try { mp?.currentPosition ?: 0 } catch (_: Exception) { 0 }
                    val dur = try { mp?.duration ?: 0 } catch (_: Exception) { 0 }
                    val playing = try { mp?.isPlaying ?: false } catch (_: Exception) { false }
                    result.success(mapOf("posMs" to pos, "durationMs" to dur, "isPlaying" to playing))
                }
                else -> result.notImplemented()
            }
        }
    }

    private fun startRealVoiceRecorder(result: MethodChannel.Result) {
        try {
            mediaRecorder?.release()
            val outFile = File(cacheDir, "xog_voice_${System.currentTimeMillis()}.m4a")
            activeVoiceFile = outFile
            voicePeaks.clear()
            val rec = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                MediaRecorder(this)
            } else {
                @Suppress("DEPRECATION")
                MediaRecorder()
            }
            rec.apply {
                setAudioSource(MediaRecorder.AudioSource.MIC)
                setOutputFormat(MediaRecorder.OutputFormat.MPEG_4)
                setAudioEncoder(MediaRecorder.AudioEncoder.AAC)
                setAudioEncodingBitRate(48000)
                setAudioSamplingRate(44100)
                setOutputFile(outFile.absolutePath)
                prepare()
                start()
            }
            mediaRecorder = rec
            voiceRecStartMs = System.currentTimeMillis()
            result.success(true)
        } catch (e: Exception) {
            result.error("REC_ERR", e.message, null)
        }
    }

    private fun readBestLastLocation(): Map<String, Double> {
        val lm = getSystemService(Context.LOCATION_SERVICE) as LocationManager
        val providers = listOf(LocationManager.GPS_PROVIDER, LocationManager.NETWORK_PROVIDER, LocationManager.PASSIVE_PROVIDER)
        var best: Location? = null
        for (p in providers) {
            try {
                val loc = lm.getLastKnownLocation(p)
                if (loc != null && (best == null || loc.accuracy < best.accuracy)) {
                    best = loc
                }
            } catch (_: SecurityException) {}
        }
        return if (best != null) {
            mapOf("lat" to best.latitude, "lng" to best.longitude)
        } else {
            throw IllegalStateException("GPS fix unavailable right now. Turn on device Location.")
        }
    }

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        when (requestCode) {
            REQ_READ_CONTACTS -> {
                val res = pendingContactsResult ?: return
                pendingContactsResult = null
                if (grantResults.isNotEmpty() && grantResults[0] == PackageManager.PERMISSION_GRANTED) {
                    Thread {
                        try {
                            val list = readDeviceContacts()
                            runOnUiThread { res.success(list) }
                        } catch (e: Exception) {
                            runOnUiThread { res.error("CONTACTS_ERROR", e.message, null) }
                        }
                    }.start()
                } else {
                    res.error("PERMISSION_DENIED", "Contacts permission denied", null)
                }
            }
            REQ_RECORD_AUDIO -> {
                val res = pendingVoicePermResult ?: return
                pendingVoicePermResult = null
                if (grantResults.isNotEmpty() && grantResults[0] == PackageManager.PERMISSION_GRANTED) {
                    startRealVoiceRecorder(res)
                } else {
                    res.error("PERMISSION_DENIED", "Microphone permission denied", null)
                }
            }
            REQ_LOCATION -> {
                val res = pendingLocationResult ?: return
                pendingLocationResult = null
                if (grantResults.any { it == PackageManager.PERMISSION_GRANTED }) {
                    try {
                        res.success(readBestLastLocation())
                    } catch (e: Exception) {
                        res.error("LOCATION_ERR", e.message, null)
                    }
                } else {
                    res.error("PERMISSION_DENIED", "Location permission denied", null)
                }
            }
        }
    }

    private fun hashPhoneNumber(raw: String): String {
        val digits = raw.replace(Regex("[^0-9]"), "")
        if (digits.length < 7) return ""
        val norm10 = if (digits.length > 10) digits.substring(digits.length - 10) else digits
        val md = MessageDigest.getInstance("SHA-256")
        val bytes = md.digest("xog_v1_$norm10".toByteArray(Charsets.UTF_8))
        return bytes.joinToString("") { "%02x".format(it) }
    }

    private fun readDeviceContacts(): List<Map<String, String>> {
        val result = ArrayList<Map<String, String>>()
        val seenHashes = HashSet<String>()
        val projection = arrayOf(
            ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME,
            ContactsContract.CommonDataKinds.Phone.NUMBER
        )
        contentResolver.query(
            ContactsContract.CommonDataKinds.Phone.CONTENT_URI,
            projection,
            null,
            null,
            "${ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME} ASC"
        )?.use { cursor ->
            val nameIdx = cursor.getColumnIndex(ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME)
            val numIdx = cursor.getColumnIndex(ContactsContract.CommonDataKinds.Phone.NUMBER)
            while (cursor.moveToNext() && result.size < 2000) {
                val name = (if (nameIdx >= 0) cursor.getString(nameIdx) else null)?.trim().orEmpty()
                val rawNum = (if (numIdx >= 0) cursor.getString(numIdx) else null)?.trim().orEmpty()
                val hash = hashPhoneNumber(rawNum)
                if (name.isNotEmpty() && hash.isNotEmpty() && seenHashes.add(hash)) {
                    result.add(mapOf("name" to name.take(80), "phone" to rawNum.take(30), "phoneHash" to hash))
                }
            }
        }
        return result
    }

    private fun extractUris(data: Intent?): List<Uri> {
        val list = ArrayList<Uri>()
        val clip: ClipData? = data?.clipData
        if (clip != null) {
            for (i in 0 until clip.itemCount) {
                clip.getItemAt(i).uri?.let { list.add(it) }
            }
        } else {
            data?.data?.let { list.add(it) }
        }
        return list
    }

    @Deprecated("Handled via Activity result")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)

        if (requestCode !in listOf(REQ_PICK_IMAGE_MULTI, REQ_CAMERA_X, REQ_PICK_VIDEO_MULTI, REQ_PICK_DOCS_MULTI)) {
            return
        }

        val res = pendingMediaResult ?: return
        pendingMediaResult = null

        if (resultCode != Activity.RESULT_OK) {
            res.success(null)
            return
        }

        val maxDim = pendingMaxDim
        val maxChars = pendingMaxChars
        val maxBytes = pendingMaxBytes

        when (requestCode) {
            REQ_CAMERA_X -> {
                val filePath = data?.getStringExtra("filePath")
                val isVideo = data?.getBooleanExtra("isVideo", false) ?: false
                if (filePath.isNullOrEmpty() || !File(filePath).exists()) {
                    res.success(null)
                    return
                }
                Thread {
                    try {
                        val file = File(filePath)
                        if (isVideo) {
                            if (file.length() > maxBytes) {
                                file.delete()
                                runOnUiThread { res.error("TOO_LARGE", "Recorded video exceeds 20 MB limit.", null) }
                                return@Thread
                            }
                            val payload = processVideoFile(file, file.name, "video/mp4") + mapOf("isVideo" to true)
                            runOnUiThread { res.success(payload) }
                        } else {
                            val payload = processImageFile(file, file.name, maxDim, maxChars) + mapOf("isVideo" to false)
                            file.delete()
                            runOnUiThread { res.success(payload) }
                        }
                    } catch (e: Exception) {
                        runOnUiThread { res.error("CAMERA_PROCESS_ERR", e.message, null) }
                    }
                }.start()
            }
            REQ_PICK_IMAGE_MULTI -> {
                val uris = extractUris(data)
                if (uris.isEmpty()) {
                    res.success(null)
                    return
                }
                Thread {
                    try {
                        val items = ArrayList<Map<String, Any>>()
                        for (uri in uris) {
                            val name = queryFileName(uri) ?: "photo_${System.currentTimeMillis()}.jpg"
                            val tempFile = File(cacheDir, "tmp_img_${System.currentTimeMillis()}_${items.size}.jpg")
                            contentResolver.openInputStream(uri)?.use { input ->
                                FileOutputStream(tempFile).use { output -> input.copyTo(output) }
                            }
                            if (tempFile.exists()) {
                                items.add(processImageFile(tempFile, name, maxDim, maxChars))
                                tempFile.delete()
                            }
                        }
                        runOnUiThread { res.success(if (items.size == 1 && data?.clipData == null) items[0] else items) }
                    } catch (e: Exception) {
                        runOnUiThread { res.error("IMAGE_ERROR", e.message, null) }
                    }
                }.start()
            }
            REQ_PICK_VIDEO_MULTI -> {
                val uris = extractUris(data)
                if (uris.isEmpty()) {
                    res.success(null)
                    return
                }
                Thread {
                    try {
                        val items = ArrayList<Map<String, Any>>()
                        for (uri in uris) {
                            val name = queryFileName(uri) ?: "video_${System.currentTimeMillis()}.mp4"
                            val mime = contentResolver.getType(uri) ?: "video/mp4"
                            val tempFile = copyUriWithLimit(uri, "tmp_vid_${System.currentTimeMillis()}_${items.size}.mp4", maxBytes)
                            items.add(processVideoFile(tempFile, name, mime))
                        }
                        runOnUiThread { res.success(if (items.size == 1 && data?.clipData == null) items[0] else items) }
                    } catch (e: Exception) {
                        runOnUiThread { res.error("VIDEO_ERROR", e.message, null) }
                    }
                }.start()
            }
            REQ_PICK_DOCS_MULTI -> {
                val uris = extractUris(data)
                if (uris.isEmpty()) {
                    res.success(null)
                    return
                }
                Thread {
                    try {
                        val docs = ArrayList<Map<String, Any>>()
                        for (uri in uris) {
                            val name = queryFileName(uri) ?: "document_${System.currentTimeMillis()}.bin"
                            val mime = contentResolver.getType(uri) ?: "application/octet-stream"
                            val safeExt = name.substringAfterLast('.', "bin").replace(Regex("[^a-zA-Z0-9]"), "")
                            val tempFile = copyUriWithLimit(uri, "tmp_doc_${System.currentTimeMillis()}_${docs.size}.$safeExt", maxBytes)
                            docs.add(
                                mapOf(
                                    "filePath" to tempFile.absolutePath,
                                    "name" to name.take(120),
                                    "mimeType" to mime.take(120),
                                    "sizeBytes" to tempFile.length()
                                )
                            )
                        }
                        runOnUiThread { res.success(docs) }
                    } catch (e: Exception) {
                        runOnUiThread { res.error("DOC_ERROR", e.message, null) }
                    }
                }.start()
            }
        }
    }

    private fun copyUriWithLimit(uri: Uri, tempName: String, maxBytes: Long): File {
        val tempFile = File(cacheDir, tempName)
        contentResolver.openInputStream(uri)?.use { input ->
            FileOutputStream(tempFile).use { output ->
                val buf = ByteArray(16384)
                var total = 0L
                while (true) {
                    val n = input.read(buf)
                    if (n < 0) break
                    total += n
                    if (total > maxBytes) {
                        tempFile.delete()
                        throw IllegalStateException("Selected file exceeds 20 MB transfer limit.")
                    }
                    output.write(buf, 0, n)
                }
            }
        } ?: throw IllegalStateException("Could not open selected file")
        return tempFile
    }

    private fun processImageFile(file: File, name: String, maxDim: Int, maxChars: Int): Map<String, Any> {
        val opts = BitmapFactory.Options().apply { inJustDecodeBounds = true }
        BitmapFactory.decodeFile(file.absolutePath, opts)
        var sample = 1
        while (opts.outWidth / sample > maxDim * 2 || opts.outHeight / sample > maxDim * 2) sample *= 2
        var bmp = BitmapFactory.decodeFile(file.absolutePath, BitmapFactory.Options().apply { inSampleSize = sample })
            ?: throw IllegalStateException("Invalid image file")

        val orientation = ExifInterface(file.absolutePath).getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL)
        val angle = when (orientation) {
            ExifInterface.ORIENTATION_ROTATE_90 -> 90f
            ExifInterface.ORIENTATION_ROTATE_180 -> 180f
            ExifInterface.ORIENTATION_ROTATE_270 -> 270f
            else -> 0f
        }
        if (angle != 0f) {
            val rotated = Bitmap.createBitmap(bmp, 0, 0, bmp.width, bmp.height, Matrix().apply { postRotate(angle) }, true)
            if (rotated != bmp) bmp.recycle()
            bmp = rotated
        }

        val maxSide = maxOf(bmp.width, bmp.height)
        if (maxSide > maxDim) {
            val scale = maxDim.toFloat() / maxSide.toFloat()
            val scaled = Bitmap.createScaledBitmap(bmp, maxOf(1, (bmp.width * scale).toInt()), maxOf(1, (bmp.height * scale).toInt()), true)
            if (scaled != bmp) bmp.recycle()
            bmp = scaled
        }

        for (q in listOf(84, 70, 56, 42, 28)) {
            val baos = ByteArrayOutputStream()
            bmp.compress(Bitmap.CompressFormat.JPEG, q, baos)
            val bytes = baos.toByteArray()
            val dataUrl = "data:image/jpeg;base64,${Base64.encodeToString(bytes, Base64.NO_WRAP)}"
            if (dataUrl.length <= maxChars) {
                bmp.recycle()
                return mapOf("dataUrl" to dataUrl, "name" to name, "size" to bytes.size)
            }
        }
        bmp.recycle()
        throw IllegalStateException("Image size too large even after compression")
    }

    private fun processVideoFile(file: File, name: String, mime: String): Map<String, Any> {
        val retriever = MediaMetadataRetriever()
        var durationMs = 0L
        var thumbDataUrl = ""
        try {
            retriever.setDataSource(file.absolutePath)
            durationMs = (retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION)?.toLongOrNull() ?: 0L).coerceIn(0L, 3600000L)
            val frame = retriever.getFrameAtTime(200_000L, MediaMetadataRetriever.OPTION_CLOSEST_SYNC) ?: retriever.frameAtTime
            if (frame != null) {
                val maxSide = maxOf(frame.width, frame.height)
                val target = if (maxSide > 480) {
                    val scale = 480f / maxSide.toFloat()
                    Bitmap.createScaledBitmap(frame, maxOf(1, (frame.width * scale).toInt()), maxOf(1, (frame.height * scale).toInt()), true)
                } else frame
                val baos = ByteArrayOutputStream()
                target.compress(Bitmap.CompressFormat.JPEG, 70, baos)
                thumbDataUrl = "data:image/jpeg;base64,${Base64.encodeToString(baos.toByteArray(), Base64.NO_WRAP)}"
                if (target != frame) target.recycle()
                frame.recycle()
            }
        } finally {
            retriever.release()
        }
        return mapOf(
            "filePath" to file.absolutePath,
            "thumbDataUrl" to thumbDataUrl,
            "durationMs" to durationMs,
            "sizeBytes" to file.length(),
            "name" to name,
            "mimeType" to mime
        )
    }

    private fun saveFileToDownloads(filePath: String?, dataUrl: String?, fileName: String, mimeType: String): String {
        val safeName = fileName.trim().replace(Regex("[\\\\/:*?\"<>|]"), "_").ifEmpty {
            "xog_media_${System.currentTimeMillis()}"
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            val values = ContentValues().apply {
                put(MediaStore.MediaColumns.DISPLAY_NAME, safeName)
                put(MediaStore.MediaColumns.MIME_TYPE, mimeType)
                put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS)
                put(MediaStore.MediaColumns.IS_PENDING, 1)
            }
            val uri = contentResolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values)
                ?: throw IllegalStateException("Could not create download entry")
            contentResolver.openOutputStream(uri)?.use { out ->
                if (!filePath.isNullOrEmpty()) {
                    File(filePath).inputStream().use { it.copyTo(out) }
                } else if (!dataUrl.isNullOrEmpty()) {
                    val comma = dataUrl.indexOf(',')
                    val b64 = if (comma >= 0) dataUrl.substring(comma + 1) else dataUrl
                    out.write(Base64.decode(b64, Base64.DEFAULT))
                } else {
                    throw IllegalArgumentException("No payload")
                }
            }
            values.clear()
            values.put(MediaStore.MediaColumns.IS_PENDING, 0)
            contentResolver.update(uri, values, null, null)
            return "Downloads/$safeName"
        } else {
            val dir = getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS) ?: cacheDir
            if (!dir.exists()) dir.mkdirs()
            val out = File(dir, safeName)
            FileOutputStream(out).use { outStream ->
                if (!filePath.isNullOrEmpty()) {
                    File(filePath).inputStream().use { it.copyTo(outStream) }
                } else if (!dataUrl.isNullOrEmpty()) {
                    val comma = dataUrl.indexOf(',')
                    val b64 = if (comma >= 0) dataUrl.substring(comma + 1) else dataUrl
                    outStream.write(Base64.decode(b64, Base64.DEFAULT))
                }
            }
            return out.absolutePath
        }
    }

    private fun queryFileName(uri: Uri): String? {
        contentResolver.query(uri, null, null, null, null)?.use { cursor ->
            if (cursor.moveToFirst()) {
                val idx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME)
                if (idx >= 0) return cursor.getString(idx)
            }
        }
        return null
    }

    private fun handleAuthIntent(intent: Intent?) {
        val data: Uri = intent?.data ?: return
        if (data.scheme == "whatschat" && data.host == "auth") {
            val idToken = data.getQueryParameter("idToken") ?: ""
            val accessToken = data.getQueryParameter("accessToken") ?: ""
            if (idToken.isNotEmpty() || accessToken.isNotEmpty()) {
                val payload = mapOf("idToken" to idToken, "accessToken" to accessToken)
                pendingAuth = payload
                authChannel?.invokeMethod("onAuthCallback", payload, object : MethodChannel.Result {
                    override fun success(result: Any?) {
                        pendingAuth = null
                    }
                    override fun error(errorCode: String, errorMessage: String?, errorDetails: Any?) {}
                    override fun notImplemented() {}
                })
            }
        }
    }

    override fun onDestroy() {
        super.onDestroy()
        try { mediaRecorder?.release() } catch (_: Exception) {}
        try { mediaPlayer?.release() } catch (_: Exception) {}
    }
}
