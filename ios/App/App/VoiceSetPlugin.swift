import Foundation
import AVFoundation
import Speech
import Capacitor

/// First-party Capacitor 9 on-device speech recognition bridge for opt-in voice set logging.
/// Prefers on-device SFSpeechRecognizer whenever supported so spoken audio stays local,
/// cleanly ducks & restores gym audio via AVAudioSession, and never runs unless tapped.
@objc(VoiceSetPlugin)
public class VoiceSetPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "VoiceSetPlugin"
    public let jsName = "VoiceSet"
    public let pluginMethods: [CAPPluginMethod] = [
        CAPPluginMethod(name: "isAvailable", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "checkPermission", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "requestPermission", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "start", returnType: CAPPluginReturnPromise),
        CAPPluginMethod(name: "stop", returnType: CAPPluginReturnPromise),
    ]

    private var audioEngine: AVAudioEngine?
    private var speechRecognizer: SFSpeechRecognizer?
    private var recognitionRequest: SFSpeechAudioBufferRecognitionRequest?
    private var recognitionTask: SFSpeechRecognitionTask?
    private var silenceTimer: Timer?
    private var latestTranscript: String = ""
    private var finalized = false

    private func microphonePermissionState() -> String {
        if #available(iOS 17.0, *) {
            switch AVAudioApplication.shared.recordPermission {
            case .granted: return "granted"
            case .denied: return "denied"
            case .undetermined: return "prompt"
            @unknown default: return "prompt"
            }
        } else {
            switch AVAudioSession.sharedInstance().recordPermission {
            case .granted: return "granted"
            case .denied: return "denied"
            case .undetermined: return "prompt"
            @unknown default: return "prompt"
            }
        }
    }

    private func combinedPermissionState() -> String {
        let speech = SFSpeechRecognizer.authorizationStatus()
        let mic = microphonePermissionState()
        if speech == .authorized && mic == "granted" {
            return "granted"
        }
        if speech == .denied || speech == .restricted || mic == "denied" {
            return "denied"
        }
        return "prompt"
    }

    private func requestMicPermission(_ completion: @escaping (Bool) -> Void) {
        if #available(iOS 17.0, *) {
            AVAudioApplication.requestRecordPermission { granted in
                DispatchQueue.main.async { completion(granted) }
            }
        } else {
            AVAudioSession.sharedInstance().requestRecordPermission { granted in
                DispatchQueue.main.async { completion(granted) }
            }
        }
    }

    @objc public func isAvailable(_ call: CAPPluginCall) {
        let recognizer = SFSpeechRecognizer(locale: Locale.current) ?? SFSpeechRecognizer(locale: Locale(identifier: "en-US"))
        let available = recognizer?.isAvailable ?? false
        let onDevice = recognizer?.supportsOnDeviceRecognition ?? false
        if available {
            call.resolve([
                "available": true,
                "onDeviceSupported": onDevice,
            ])
        } else {
            call.resolve([
                "available": false,
                "onDeviceSupported": false,
                "reason": "Speech recognition is not available on this device.",
            ])
        }
    }

    @objc public func checkPermission(_ call: CAPPluginCall) {
        call.resolve(["status": combinedPermissionState()])
    }

    @objc public func requestPermission(_ call: CAPPluginCall) {
        SFSpeechRecognizer.requestAuthorization { [weak self] status in
            DispatchQueue.main.async {
                guard let self else { return }
                guard status == .authorized else {
                    call.resolve(["status": self.combinedPermissionState()])
                    return
                }
                self.requestMicPermission { _ in
                    call.resolve(["status": self.combinedPermissionState()])
                }
            }
        }
    }

    @objc public func start(_ call: CAPPluginCall) {
        let language = call.getString("language") ?? Locale.current.identifier
        let preferOnDevice = call.getBool("preferOnDevice") ?? true

        DispatchQueue.main.async { [weak self] in
            guard let self else { return }
            guard self.combinedPermissionState() == "granted" else {
                call.resolve(["started": false])
                self.notifyListeners("voiceError", data: ["message": "Microphone or speech access is turned off in Settings."])
                return
            }

            self.teardownEngine(emitFinal: false, emitIdle: false)

            let recognizer = SFSpeechRecognizer(locale: Locale(identifier: language))
                ?? SFSpeechRecognizer(locale: Locale(identifier: "en-US"))
            guard let recognizer, recognizer.isAvailable else {
                call.resolve(["started": false])
                self.notifyListeners("voiceError", data: ["message": "Speech recognition is unavailable right now."])
                return
            }

            let audioSession = AVAudioSession.sharedInstance()
            let audioOptions: AVAudioSession.CategoryOptions = {
                #if compiler(>=6.2)
                return [.duckOthers, .defaultToSpeaker, .allowBluetoothHFP]
                #else
                return [.duckOthers, .defaultToSpeaker, .allowBluetooth]
                #endif
            }()
            do {
                try audioSession.setCategory(.playAndRecord, mode: .measurement, options: audioOptions)
                try audioSession.setActive(true, options: .notifyOthersOnDeactivation)
            } catch {
                call.resolve(["started": false])
                self.notifyListeners("voiceError", data: ["message": "Microphone is busy right now."])
                return
            }

            let request = SFSpeechAudioBufferRecognitionRequest()
            request.shouldReportPartialResults = true
            let useOnDevice = preferOnDevice && recognizer.supportsOnDeviceRecognition
            request.requiresOnDeviceRecognition = useOnDevice

            let engine = AVAudioEngine()
            let inputNode = engine.inputNode
            let format = inputNode.outputFormat(forBus: 0)
            guard format.sampleRate > 0 else {
                try? audioSession.setActive(false, options: .notifyOthersOnDeactivation)
                call.resolve(["started": false])
                self.notifyListeners("voiceError", data: ["message": "Microphone input is unavailable on this device."])
                return
            }

            self.speechRecognizer = recognizer
            self.recognitionRequest = request
            self.audioEngine = engine
            self.latestTranscript = ""
            self.finalized = false

            inputNode.removeTap(onBus: 0)
            inputNode.installTap(onBus: 0, bufferSize: 1024, format: format) { [weak request] buffer, _ in
                request?.append(buffer)
            }

            self.recognitionTask = recognizer.recognitionTask(with: request) { [weak self] result, error in
                DispatchQueue.main.async {
                    guard let self else { return }
                    if let result {
                        let text = result.bestTranscription.formattedString.trimmingCharacters(in: .whitespacesAndNewlines)
                        if !text.isEmpty {
                            self.latestTranscript = text
                            self.notifyListeners("voicePartial", data: ["transcript": text])
                            self.scheduleSilenceStop(seconds: 1.8)
                        }
                        if result.isFinal {
                            self.teardownEngine(emitFinal: true, emitIdle: true)
                            return
                        }
                    }
                    if let error, !self.finalized {
                        let hadTranscript = !self.latestTranscript.isEmpty
                        if hadTranscript {
                            self.teardownEngine(emitFinal: true, emitIdle: true)
                        } else {
                            self.teardownEngine(emitFinal: false, emitIdle: true)
                            let nsErr = error as NSError
                            // Ignore expected cancel codes (216 / 203).
                            if nsErr.code != 216 && nsErr.code != 203 {
                                self.notifyListeners("voiceError", data: ["message": "Could not hear a set. Try again."])
                            }
                        }
                    }
                }
            }

            do {
                engine.prepare()
                try engine.start()
                self.notifyListeners("voiceState", data: ["state": "listening"])
                self.scheduleSilenceStop(seconds: 5.5)
                call.resolve(["started": true, "onDevice": useOnDevice])
            } catch {
                self.teardownEngine(emitFinal: false, emitIdle: true)
                call.resolve(["started": false])
                self.notifyListeners("voiceError", data: ["message": "Could not start voice listening."])
            }
        }
    }

    @objc public func stop(_ call: CAPPluginCall) {
        DispatchQueue.main.async { [weak self] in
            self?.teardownEngine(emitFinal: true, emitIdle: true)
            call.resolve()
        }
    }

    private func scheduleSilenceStop(seconds: TimeInterval) {
        silenceTimer?.invalidate()
        silenceTimer = Timer.scheduledTimer(withTimeInterval: seconds, repeats: false) { [weak self] _ in
            self?.teardownEngine(emitFinal: true, emitIdle: true)
        }
    }

    private func teardownEngine(emitFinal: Bool, emitIdle: Bool) {
        silenceTimer?.invalidate()
        silenceTimer = nil

        let shouldEmitFinal = emitFinal && !finalized && !latestTranscript.isEmpty
        let finalText = latestTranscript
        if emitFinal {
            finalized = true
        }

        if let engine = audioEngine {
            if engine.isRunning {
                engine.stop()
            }
            engine.inputNode.removeTap(onBus: 0)
        }
        audioEngine = nil

        recognitionRequest?.endAudio()
        recognitionRequest = nil

        recognitionTask?.cancel()
        recognitionTask = nil
        speechRecognizer = nil
        latestTranscript = ""

        try? AVAudioSession.sharedInstance().setActive(false, options: .notifyOthersOnDeactivation)

        if shouldEmitFinal {
            notifyListeners("voiceFinal", data: ["transcript": finalText])
        }
        if emitIdle {
            notifyListeners("voiceState", data: ["state": "idle"])
        }
    }
}
