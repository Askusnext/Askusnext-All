package `in`.askussolutions.khata

import android.Manifest
import android.bluetooth.BluetoothManager
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import io.flutter.embedding.android.FlutterFragmentActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel
import java.io.IOException
import java.util.UUID
import kotlin.concurrent.thread

/** Also sends receipts to a Bluetooth printer that is paired with the phone. lib/printer.dart makes what is sent. */
class MainActivity : FlutterFragmentActivity() {
    private var asked: MethodChannel.Result? = null

    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, "khata/printer").setMethodCallHandler { call, result ->
            when (call.method) {
                "allow" -> allow(result)
                "printers" -> printers(result)
                "send" -> send(call.argument<String>("address")!!, call.argument<ByteArray>("data")!!, result)
                else -> result.notImplemented()
            }
        }
    }

    /** Android 12 and later ask the person before an app may use paired devices. */
    private fun allow(result: MethodChannel.Result) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S || ContextCompat.checkSelfPermission(this, Manifest.permission.BLUETOOTH_CONNECT) == PackageManager.PERMISSION_GRANTED) return result.success(true)
        asked?.success(false)
        asked = result
        ActivityCompat.requestPermissions(this, arrayOf(Manifest.permission.BLUETOOTH_CONNECT), ASK)
    }

    override fun onRequestPermissionsResult(requestCode: Int, permissions: Array<String>, grantResults: IntArray) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
        if (requestCode != ASK) return
        asked?.success(grantResults.firstOrNull() == PackageManager.PERMISSION_GRANTED)
        asked = null
    }

    private fun printers(result: MethodChannel.Result) {
        val adapter = getSystemService(BluetoothManager::class.java)?.adapter
        try {
            when {
                adapter == null -> result.error("none", null, null)
                !adapter.isEnabled -> result.error("off", null, null)
                else -> result.success(adapter.bondedDevices.map { mapOf("name" to (it.name ?: it.address), "address" to it.address) })
            }
        } catch (e: SecurityException) {
            result.error("refused", null, null)
        }
    }

    /** Connects, sends and lets go again, so that another phone can print next. A thread does it, because it waits for the paper. */
    private fun send(address: String, data: ByteArray, result: MethodChannel.Result) {
        thread {
            val problem = try {
                val adapter = getSystemService(BluetoothManager::class.java)!!.adapter
                adapter.getRemoteDevice(address).createRfcommSocketToServiceRecord(SERIAL).use { socket ->
                    socket.connect()
                    for (start in data.indices step PIECE) socket.outputStream.write(data, start, minOf(PIECE, data.size - start))
                    socket.outputStream.flush()
                    Thread.sleep(500L + data.size / 30) // closing sooner cuts off what the printer has not taken yet
                }
                null
            } catch (e: IOException) {
                "lost"
            } catch (e: SecurityException) {
                "refused"
            }
            runOnUiThread { if (problem == null) result.success(null) else result.error(problem, null, null) }
        }
    }

    private companion object {
        const val ASK = 5801
        const val PIECE = 1024
        /** The address of the serial port that receipt printers listen on. */
        val SERIAL: UUID = UUID.fromString("00001101-0000-1000-8000-00805F9B34FB")
    }
}
