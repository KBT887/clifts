package dev.ghostaistudio.clifts

import android.content.Intent
import android.util.Log
import androidx.activity.result.ActivityResult
import androidx.health.connect.client.HealthConnectClient
import androidx.health.connect.client.PermissionController
import androidx.health.connect.client.permission.HealthPermission
import androidx.health.connect.client.records.ExerciseSessionRecord
import androidx.health.connect.client.records.metadata.Metadata
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.ActivityCallback
import com.getcapacitor.annotation.CapacitorPlugin
import java.time.Instant
import java.time.ZoneId
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineExceptionHandler
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.cancel
import kotlinx.coroutines.launch

/**
 * First-party Capacitor 9 Health Connect plugin for C' Lifts.
 * Requests ONLY android.permission.health.WRITE_EXERCISE (zero read permissions, zero unused health types),
 * writing manual strength training sessions (EXERCISE_TYPE_STRENGTH_TRAINING) with exact timestamps
 * and clientRecordId deduplication (zero invented calories or heart rate).
 */
@CapacitorPlugin(name = "HealthSync")
class HealthSyncPlugin : Plugin() {
    companion object {
        private const val TAG = "CliftsHealthSync"
        private val WRITE_EXERCISE_PERMISSION =
            HealthPermission.getWritePermission(ExerciseSessionRecord::class)
    }

    private val pluginScope = CoroutineScope(
        SupervisorJob() + Dispatchers.IO +
            CoroutineExceptionHandler { _, throwable ->
                Log.e(TAG, "Unhandled Health Connect coroutine error", throwable)
            },
    )

    private val permissionContract = PermissionController.createRequestPermissionResultContract()

    override fun handleOnDestroy() {
        super.handleOnDestroy()
        pluginScope.cancel()
    }

    private fun availabilityReason(sdkStatus: Int): String? = when (sdkStatus) {
        HealthConnectClient.SDK_AVAILABLE -> null
        HealthConnectClient.SDK_UNAVAILABLE_PROVIDER_UPDATE_REQUIRED ->
            "Install or update Health Connect from Google Play to sync strength workouts."
        else -> "Health Connect is not available on this device."
    }

    @PluginMethod
    fun isAvailable(call: PluginCall) {
        val status = HealthConnectClient.getSdkStatus(context)
        val available = status == HealthConnectClient.SDK_AVAILABLE
        val ret = JSObject()
        ret.put("available", available)
        ret.put("platform", "android")
        availabilityReason(status)?.let { ret.put("reason", it) }
        call.resolve(ret)
    }

    @PluginMethod
    fun checkPermission(call: PluginCall) {
        if (HealthConnectClient.getSdkStatus(context) != HealthConnectClient.SDK_AVAILABLE) {
            call.resolve(JSObject().put("status", "unavailable"))
            return
        }
        pluginScope.launch {
            try {
                val client = HealthConnectClient.getOrCreate(context)
                val granted = client.permissionController.getGrantedPermissions()
                val status = if (WRITE_EXERCISE_PERMISSION in granted) "granted" else "prompt"
                call.resolve(JSObject().put("status", status))
            } catch (e: CancellationException) {
                throw e
            } catch (e: Throwable) {
                Log.w(TAG, "checkPermission failed", e)
                call.resolve(JSObject().put("status", "unavailable"))
            }
        }
    }

    @PluginMethod
    fun requestPermission(call: PluginCall) {
        if (HealthConnectClient.getSdkStatus(context) != HealthConnectClient.SDK_AVAILABLE) {
            call.resolve(JSObject().put("status", "unavailable"))
            return
        }
        pluginScope.launch {
            try {
                val client = HealthConnectClient.getOrCreate(context)
                val granted = client.permissionController.getGrantedPermissions()
                if (WRITE_EXERCISE_PERMISSION in granted) {
                    call.resolve(JSObject().put("status", "granted"))
                    return@launch
                }
                val intent = permissionContract.createIntent(context, setOf(WRITE_EXERCISE_PERMISSION))
                bridge.activity.runOnUiThread {
                    try {
                        startActivityForResult(call, intent, "handleHealthPermissionResult")
                    } catch (e: Exception) {
                        Log.w(TAG, "Failed to open Health Connect permission screen", e)
                        call.resolve(JSObject().put("status", "denied"))
                    }
                }
            } catch (e: CancellationException) {
                throw e
            } catch (e: Throwable) {
                Log.w(TAG, "requestPermission failed", e)
                call.resolve(JSObject().put("status", "denied"))
            }
        }
    }

    @ActivityCallback
    private fun handleHealthPermissionResult(call: PluginCall?, result: ActivityResult) {
        if (call == null) return
        val granted = permissionContract.parseResult(result.resultCode, result.data)
        if (WRITE_EXERCISE_PERMISSION in granted) {
            call.resolve(JSObject().put("status", "granted"))
            return
        }
        // Re-verify directly with Health Connect in case the user toggled permission in system UI.
        pluginScope.launch {
            try {
                val client = HealthConnectClient.getOrCreate(context)
                val current = client.permissionController.getGrantedPermissions()
                val status = if (WRITE_EXERCISE_PERMISSION in current) "granted" else "denied"
                call.resolve(JSObject().put("status", status))
            } catch (_: Throwable) {
                call.resolve(JSObject().put("status", "denied"))
            }
        }
    }

    @PluginMethod
    fun writeStrengthWorkout(call: PluginCall) {
        if (HealthConnectClient.getSdkStatus(context) != HealthConnectClient.SDK_AVAILABLE) {
            call.resolve(JSObject().put("written", false))
            return
        }

        val sessionId = call.getString("sessionId") ?: ""
        val title = call.getString("title") ?: "C' Lifts strength session"
        val startAtMs = call.getLong("startAtMs", 0L) ?: 0L
        val endAtMs = call.getLong("endAtMs", 0L) ?: 0L
        val setCount = (call.getInt("setCount", 1) ?: 1).coerceAtLeast(1)
        val rawNotes = call.getString("notes")?.trim().orEmpty()
        val notesSummary = if (rawNotes.isNotEmpty()) {
            "$setCount sets · $rawNotes"
        } else {
            "$setCount sets logged in C' Lifts"
        }

        if (startAtMs <= 0L || endAtMs <= startAtMs) {
            call.resolve(JSObject().put("written", false))
            return
        }

        pluginScope.launch {
            try {
                val client = HealthConnectClient.getOrCreate(context)
                val granted = client.permissionController.getGrantedPermissions()
                if (WRITE_EXERCISE_PERMISSION !in granted) {
                    call.resolve(JSObject().put("written", false))
                    return@launch
                }

                val startInstant = Instant.ofEpochMilli(startAtMs)
                val endInstant = Instant.ofEpochMilli(endAtMs)
                val zoneRules = ZoneId.systemDefault().rules
                val metadata = if (sessionId.isNotEmpty()) {
                    Metadata.manualEntry(clientRecordId = sessionId)
                } else {
                    Metadata.manualEntry()
                }

                val record = ExerciseSessionRecord(
                    startTime = startInstant,
                    startZoneOffset = zoneRules.getOffset(startInstant),
                    endTime = endInstant,
                    endZoneOffset = zoneRules.getOffset(endInstant),
                    exerciseType = ExerciseSessionRecord.EXERCISE_TYPE_STRENGTH_TRAINING,
                    title = title,
                    notes = notesSummary,
                    metadata = metadata,
                )

                val response = client.insertRecords(listOf(record))
                val ret = JSObject()
                ret.put("written", true)
                response.recordIdsList.firstOrNull()?.let { ret.put("recordId", it) }
                call.resolve(ret)
            } catch (e: CancellationException) {
                throw e
            } catch (e: Throwable) {
                Log.w(TAG, "writeStrengthWorkout failed", e)
                call.resolve(JSObject().put("written", false))
            }
        }
    }

    @PluginMethod
    fun openSettings(call: PluginCall) {
        try {
            val intent = Intent(HealthConnectClient.ACTION_HEALTH_CONNECT_SETTINGS)
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            context.startActivity(intent)
        } catch (e: Exception) {
            Log.w(TAG, "Could not open Health Connect settings", e)
        }
        call.resolve()
    }
}
