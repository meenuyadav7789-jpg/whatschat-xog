package com.whatschat.app

import android.Manifest
import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.view.Gravity
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.TextView
import android.widget.Toast
import androidx.camera.core.Camera
import androidx.camera.core.CameraSelector
import androidx.camera.core.ImageCapture
import androidx.camera.core.ImageCaptureException
import androidx.camera.core.Preview
import androidx.camera.lifecycle.ProcessCameraProvider
import androidx.camera.video.FileOutputOptions
import androidx.camera.video.Quality
import androidx.camera.video.QualitySelector
import androidx.camera.video.Recorder
import androidx.camera.video.Recording
import androidx.camera.video.VideoCapture
import androidx.camera.video.VideoRecordEvent
import androidx.camera.view.PreviewView
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import androidx.fragment.app.FragmentActivity
import java.io.File

class CameraCaptureActivity : FragmentActivity() {
    private lateinit var previewView: PreviewView
    private lateinit var statusTimerText: TextView
    private lateinit var flashBtn: TextView
    private lateinit var switchCamBtn: TextView
    private lateinit var modeBtn: TextView
    private lateinit var captureBtn: TextView

    private var cameraProvider: ProcessCameraProvider? = null
    private var camera: Camera? = null
    private var imageCapture: ImageCapture? = null
    private var videoCapture: VideoCapture<Recorder>? = null
    private var activeRecording: Recording? = null

    private var useFrontCamera = false
    private var flashOn = false
    private var videoMode = false
    private var recSeconds = 0
    private val timerHandler = Handler(Looper.getMainLooper())
    private val timerRunnable = object : Runnable {
        override fun run() {
            recSeconds++
            val m = recSeconds / 60
            val s = recSeconds % 60
            statusTimerText.text = String.format("REC %02d:%02d", m, s)
            if (recSeconds >= 45) {
                stopVideoRecording()
            } else {
                timerHandler.postDelayed(this, 1000)
            }
        }
    }

    companion object {
        private const val REQ_CAM_PERMS = 2001
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        videoMode = intent.getBooleanExtra("videoMode", false)
        buildUi()
        if (hasPermissions()) {
            startCamera()
        } else {
            ActivityCompat.requestPermissions(
                this,
                arrayOf(Manifest.permission.CAMERA, Manifest.permission.RECORD_AUDIO),
                REQ_CAM_PERMS
            )
        }
    }

    private fun hasPermissions(): Boolean {
        val camOk = ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED
        val micOk = ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED
        return camOk && micOk
    }

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<out String>, grantResults: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode == REQ_CAM_PERMS) {
            if (ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA) == PackageManager.PERMISSION_GRANTED) {
                startCamera()
            } else {
                Toast.makeText(this, "Camera permission is required.", Toast.LENGTH_SHORT).show()
                setResult(Activity.RESULT_CANCELED)
                finish()
            }
        }
    }

    private fun buildUi() {
        val root = FrameLayout(this).apply { setBackgroundColor(Color.BLACK) }
        previewView = PreviewView(this)
        root.addView(previewView, FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT))

        val topBar = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setPadding(36, 48, 36, 24)
            setBackgroundColor(Color.parseColor("#66000000"))
        }

        val closeBtn = makePillButton("Close") {
            setResult(Activity.RESULT_CANCELED)
            finish()
        }
        statusTimerText = TextView(this).apply {
            setTextColor(Color.WHITE)
            textSize = 14f
            gravity = Gravity.CENTER
            text = if (videoMode) "VIDEO" else "PHOTO"
            layoutParams = LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f)
        }
        flashBtn = makePillButton("Flash: Off") {
            flashOn = !flashOn
            flashBtn.text = if (flashOn) "Flash: On" else "Flash: Off"
            camera?.cameraControl?.enableTorch(flashOn)
            imageCapture?.flashMode = if (flashOn) ImageCapture.FLASH_MODE_ON else ImageCapture.FLASH_MODE_OFF
        }
        topBar.addView(closeBtn)
        topBar.addView(statusTimerText)
        topBar.addView(flashBtn)

        val bottomBar = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER
            setPadding(32, 32, 32, 64)
            setBackgroundColor(Color.parseColor("#88000000"))
        }

        modeBtn = makePillButton(if (videoMode) "Photo" else "Video") {
            if (activeRecording != null) return@makePillButton
            videoMode = !videoMode
            modeBtn.text = if (videoMode) "Photo" else "Video"
            statusTimerText.text = if (videoMode) "VIDEO" else "PHOTO"
            captureBtn.text = if (videoMode) "REC" else "SNAP"
        }

        captureBtn = TextView(this).apply {
            text = if (videoMode) "REC" else "SNAP"
            setTextColor(Color.BLACK)
            setBackgroundColor(Color.WHITE)
            gravity = Gravity.CENTER
            textSize = 15f
            setPadding(48, 30, 48, 30)
            layoutParams = LinearLayout.LayoutParams(LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply {
                setMargins(42, 0, 42, 0)
            }
            setOnClickListener {
                if (videoMode) {
                    if (activeRecording == null) startVideoRecording() else stopVideoRecording()
                } else {
                    takePhoto()
                }
            }
        }

        switchCamBtn = makePillButton("Flip") {
            if (activeRecording != null) return@makePillButton
            useFrontCamera = !useFrontCamera
            flashOn = false
            flashBtn.text = "Flash: Off"
            bindCameraUseCases()
        }

        bottomBar.addView(modeBtn)
        bottomBar.addView(captureBtn)
        bottomBar.addView(switchCamBtn)

        root.addView(topBar, FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.WRAP_CONTENT, Gravity.TOP))
        root.addView(bottomBar, FrameLayout.LayoutParams(FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.WRAP_CONTENT, Gravity.BOTTOM))
        setContentView(root)
    }

    private fun makePillButton(label: String, onClick: () -> Unit): TextView {
        return TextView(this).apply {
            text = label
            setTextColor(Color.WHITE)
            setBackgroundColor(Color.parseColor("#33FFFFFF"))
            setPadding(28, 16, 28, 16)
            textSize = 13f
            setOnClickListener { onClick() }
        }
    }

    private fun startCamera() {
        val future = ProcessCameraProvider.getInstance(this)
        future.addListener({
            cameraProvider = future.get()
            bindCameraUseCases()
        }, ContextCompat.getMainExecutor(this))
    }

    private fun bindCameraUseCases() {
        val provider = cameraProvider ?: return
        val selector = if (useFrontCamera) CameraSelector.DEFAULT_FRONT_CAMERA else CameraSelector.DEFAULT_BACK_CAMERA
        val preview = Preview.Builder().build().also { it.surfaceProvider = previewView.surfaceProvider }
        imageCapture = ImageCapture.Builder()
            .setFlashMode(if (flashOn) ImageCapture.FLASH_MODE_ON else ImageCapture.FLASH_MODE_OFF)
            .build()
        val recorder = Recorder.Builder()
            .setQualitySelector(QualitySelector.from(Quality.SD))
            .build()
        videoCapture = VideoCapture.withOutput(recorder)

        try {
            provider.unbindAll()
            camera = provider.bindToLifecycle(this, selector, preview, imageCapture, videoCapture)
        } catch (e: Exception) {
            Toast.makeText(this, "Camera bind error: ${e.message}", Toast.LENGTH_SHORT).show()
        }
    }

    private fun takePhoto() {
        val ic = imageCapture ?: return
        val outFile = File(cacheDir, "xog_cam_${System.currentTimeMillis()}.jpg")
        val outputOptions = ImageCapture.OutputFileOptions.Builder(outFile).build()
        ic.takePicture(outputOptions, ContextCompat.getMainExecutor(this), object : ImageCapture.OnImageSavedCallback {
            override fun onImageSaved(outputFileResults: ImageCapture.OutputFileResults) {
                val resIntent = Intent().apply {
                    putExtra("filePath", outFile.absolutePath)
                    putExtra("isVideo", false)
                }
                setResult(Activity.RESULT_OK, resIntent)
                finish()
            }
            override fun onError(exception: ImageCaptureException) {
                Toast.makeText(this@CameraCaptureActivity, "Capture failed: ${exception.message}", Toast.LENGTH_SHORT).show()
            }
        })
    }

    private fun startVideoRecording() {
        val vc = videoCapture ?: return
        val outFile = File(cacheDir, "xog_vid_${System.currentTimeMillis()}.mp4")
        val outputOptions = FileOutputOptions.Builder(outFile).build()
        var pending = vc.output.prepareRecording(this, outputOptions)
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
            pending = pending.withAudioEnabled()
        }
        recSeconds = 0
        captureBtn.setBackgroundColor(Color.RED)
        captureBtn.setTextColor(Color.WHITE)
        captureBtn.text = "STOP"
        statusTimerText.text = "REC 00:00"
        timerHandler.postDelayed(timerRunnable, 1000)

        activeRecording = pending.start(ContextCompat.getMainExecutor(this)) { ev ->
            if (ev is VideoRecordEvent.Finalize) {
                timerHandler.removeCallbacks(timerRunnable)
                activeRecording = null
                if (!ev.hasError()) {
                    val resIntent = Intent().apply {
                        putExtra("filePath", outFile.absolutePath)
                        putExtra("isVideo", true)
                    }
                    setResult(Activity.RESULT_OK, resIntent)
                    finish()
                } else {
                    outFile.delete()
                    Toast.makeText(this, "Video record error", Toast.LENGTH_SHORT).show()
                    captureBtn.setBackgroundColor(Color.WHITE)
                    captureBtn.setTextColor(Color.BLACK)
                    captureBtn.text = "REC"
                }
            }
        }
    }

    private fun stopVideoRecording() {
        activeRecording?.stop()
        activeRecording = null
        timerHandler.removeCallbacks(timerRunnable)
    }

    override fun onDestroy() {
        super.onDestroy()
        timerHandler.removeCallbacks(timerRunnable)
        activeRecording?.stop()
    }
}
