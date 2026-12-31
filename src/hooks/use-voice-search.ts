"use client";

// Голосовой ввод в поиске: запись короткой фразы через MediaRecorder
// (opus, ~32 кбит/с), авто-остановка по тишине (VAD по громкости) и отправка
// аудио в POST /api/voice/transcribe. Текст возвращается через onResult.
//
// Запись идёт только в защищённом контексте (HTTPS или localhost) — иначе
// браузер не даёт доступ к микрофону: supported=false, а toggle сообщает
// причину через onError ("insecure" / "unsupported").

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import {
  createSilenceDetector,
  detectVoiceSupport,
  pickVoiceMimeType,
  VOICE_MIN_SPEECH_MS,
  type SilenceVerdict,
  type VoiceUnavailableReason,
} from "@/lib/voice";

export type VoiceSearchState = "idle" | "recording" | "processing";

export type VoiceSearchError =
  | "mic-denied"
  | "empty"
  | "rate-limited"
  | "unavailable"
  | "network"
  | VoiceUnavailableReason;

export interface UseVoiceSearchOptions {
  onResult: (text: string) => void;
  onError: (error: VoiceSearchError) => void;
}

export interface UseVoiceSearchResult {
  state: VoiceSearchState;
  /** Браузер умеет записывать звук и страница открыта в защищённом контексте. */
  supported: boolean;
  /** Почему запись недоступна (null — можно записывать). */
  unavailableReason: VoiceUnavailableReason | null;
  /** Начать запись или остановить её (повторное нажатие отправляет аудио). */
  toggle: () => void;
  /** Начать запись, если сейчас idle (для кнопки «Повторить»). */
  start: () => void;
  /** Отменить запись/распознавание без результата. */
  cancel: () => void;
}

const RECORDING_BITS_PER_SECOND = 32_000;
const VAD_POLL_MS = 100;

function readVoiceState(ref: { current: VoiceSearchState }): VoiceSearchState {
  return ref.current;
}

const subscribeNoop = () => () => {};

function currentVoiceUnavailableReason(): VoiceUnavailableReason | null {
  if (typeof window === "undefined") return "unsupported";
  const isSecureContext = window.isSecureContext === true;
  if (!isSecureContext) return "insecure";
  if (typeof navigator === "undefined" || !navigator.mediaDevices?.getUserMedia) {
    return "unsupported";
  }
  if (typeof MediaRecorder === "undefined") return "unsupported";
  return detectVoiceSupport({
    isSecureContext,
    hasGetUserMedia: true,
    hasMediaRecorder: true,
    isTypeSupported: (mimeType) => MediaRecorder.isTypeSupported(mimeType),
  });
}

export function useVoiceSearch({
  onResult,
  onError,
}: UseVoiceSearchOptions): UseVoiceSearchResult {
  const [state, setState] = useState<VoiceSearchState>("idle");
  // Поддержка определяется на клиенте (на сервере — null, «можно»); на изменения
  // не подписываемся — окружение статично.
  const unavailableReason = useSyncExternalStore(
    subscribeNoop,
    currentVoiceUnavailableReason,
    () => null,
  );
  const supported = unavailableReason === null;

  const stateRef = useRef<VoiceSearchState>("idle");
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const discardRef = useRef(false);
  const requestIdRef = useRef(0);
  // Сколько речи намерено VAD-детектором за текущую запись; speechMeterRef —
  // работает ли замер (без AudioContext не отсекаем по длительности).
  const speechMsRef = useRef(0);
  const speechMeterRef = useRef(false);
  const onResultRef = useRef(onResult);
  const onErrorRef = useRef(onError);

  useEffect(() => {
    onResultRef.current = onResult;
    onErrorRef.current = onError;
  }, [onResult, onError]);

  const setVoiceState = useCallback((next: VoiceSearchState) => {
    stateRef.current = next;
    setState(next);
  }, []);

  const releaseResources = useCallback(() => {
    if (pollRef.current !== null) {
      clearInterval(pollRef.current);
      pollRef.current = null;
    }
    if (audioContextRef.current) {
      void audioContextRef.current.close().catch(() => {});
      audioContextRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    recorderRef.current = null;
  }, []);

  const sendAudio = useCallback(
    async (blob: Blob, mimeType: string) => {
      const requestId = requestIdRef.current + 1;
      requestIdRef.current = requestId;
      setVoiceState("processing");

      const extension = mimeType.includes("mp4") ? "mp4" : mimeType.includes("ogg") ? "ogg" : "webm";
      const form = new FormData();
      form.append("audio", blob, `voice.${extension}`);

      try {
        const response = await fetch("/api/voice/transcribe", { method: "POST", body: form });
        if (requestIdRef.current !== requestId) return;
        if (response.ok) {
          const data = (await response.json().catch(() => null)) as { text?: unknown } | null;
          const text = typeof data?.text === "string" ? data.text.trim() : "";
          setVoiceState("idle");
          if (text) onResultRef.current(text);
          else onErrorRef.current("empty");
          return;
        }
        setVoiceState("idle");
        if (response.status === 422) onErrorRef.current("empty");
        else if (response.status === 429) onErrorRef.current("rate-limited");
        else if (response.status === 404 || response.status >= 500) onErrorRef.current("unavailable");
        else onErrorRef.current("network");
      } catch {
        if (requestIdRef.current !== requestId) return;
        setVoiceState("idle");
        onErrorRef.current("network");
      }
    },
    [setVoiceState],
  );

  const stopRecording = useCallback(
    (discard: boolean) => {
      discardRef.current = discard;
      if (discard) setVoiceState("idle");
      const recorder = recorderRef.current;
      if (!recorder || recorder.state === "inactive") {
        if (!discard) {
          releaseResources();
          setVoiceState("idle");
        }
        return;
      }
      recorder.stop();
    },
    [releaseResources, setVoiceState],
  );

  const startRecording = useCallback(async () => {
    if (stateRef.current !== "idle" || currentVoiceUnavailableReason() !== null) return;
    setVoiceState("recording");
    discardRef.current = false;
    chunksRef.current = [];
    speechMsRef.current = 0;
    speechMeterRef.current = false;

    // AudioContext создаём синхронно, ещё внутри обработчика клика: на iOS Safari
    // контекст, созданный после await getUserMedia, остаётся suspended — анализатор
    // возвращает тишину и авто-остановка по паузе не срабатывает.
    let audioContext: AudioContext | null = null;
    try {
      audioContext = new AudioContext();
      if (audioContext.state === "suspended") {
        void audioContext.resume().catch(() => {});
      }
    } catch {
      audioContext = null;
    }
    const closeAudioContext = () => {
      if (audioContext) void audioContext.close().catch(() => {});
    };

    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          channelCount: 1,
          echoCancellation: true,
          noiseSuppression: true,
          // Тихий голос/дешёвая гарнитура: браузер сам поднимает уровень до нормального
          autoGainControl: true,
        },
      });
    } catch {
      closeAudioContext();
      setVoiceState("idle");
      onErrorRef.current("mic-denied");
      return;
    }

    // Пока ждали разрешение на микрофон, пользователь мог отменить запись
    if (discardRef.current || readVoiceState(stateRef) !== "recording") {
      stream.getTracks().forEach((track) => track.stop());
      closeAudioContext();
      return;
    }

    const mimeType = pickVoiceMimeType((mime) => MediaRecorder.isTypeSupported(mime));
    let recorder: MediaRecorder;
    try {
      recorder = new MediaRecorder(stream, {
        mimeType,
        audioBitsPerSecond: RECORDING_BITS_PER_SECOND,
      });
    } catch {
      stream.getTracks().forEach((track) => track.stop());
      closeAudioContext();
      setVoiceState("idle");
      onErrorRef.current("unavailable");
      return;
    }

    streamRef.current = stream;
    recorderRef.current = recorder;

    recorder.ondataavailable = (event) => {
      if (event.data && event.data.size > 0) chunksRef.current.push(event.data);
    };
    recorder.onerror = () => {
      discardRef.current = true;
      releaseResources();
      if (stateRef.current !== "processing") setVoiceState("idle");
      onErrorRef.current("network");
    };
    recorder.onstop = () => {
      const blob = new Blob(chunksRef.current, { type: mimeType });
      const discard = discardRef.current;
      chunksRef.current = [];
      releaseResources();
      if (discard || blob.size === 0) {
        setVoiceState("idle");
        return;
      }
      // Слишком короткая «речь» — это шум/клик: не гоняем аудио на сервер
      if (speechMeterRef.current && speechMsRef.current < VOICE_MIN_SPEECH_MS) {
        setVoiceState("idle");
        onErrorRef.current("empty");
        return;
      }
      void sendAudio(blob, mimeType);
    };

    recorder.start();

    // Авто-остановка по тишине: пауза после фразы (или молчание в начале) сама
    // закрывает запись и запускает распознавание — кнопку «стоп» жать не нужно.
    // Если анализатор недоступен, запись остановит пользователь кнопкой/Escape.
    if (audioContext) {
      try {
        const analyser = audioContext.createAnalyser();
        analyser.fftSize = 1024;
        audioContext.createMediaStreamSource(stream).connect(analyser);
        const samples = new Uint8Array(analyser.fftSize);
        const detector = createSilenceDetector();
        audioContextRef.current = audioContext;
        speechMeterRef.current = true;

        pollRef.current = setInterval(() => {
          if (recorderRef.current !== recorder || recorder.state !== "recording") return;
          analyser.getByteTimeDomainData(samples);
          let sum = 0;
          for (let i = 0; i < samples.length; i += 1) {
            const value = (samples[i] - 128) / 128;
            sum += value * value;
          }
          const rms = Math.sqrt(sum / samples.length);
          const verdict: SilenceVerdict = detector.feed(rms, performance.now());
          speechMsRef.current = detector.speechMs();
          if (verdict === "stop") stopRecording(false);
        }, VAD_POLL_MS);
      } catch {
        // Без анализа громкости запись остановит пользователь
        closeAudioContext();
      }
    }
  }, [releaseResources, sendAudio, setVoiceState, stopRecording]);

  const cancel = useCallback(() => {
    if (stateRef.current === "recording") {
      stopRecording(true);
      return;
    }
    if (stateRef.current === "processing") {
      requestIdRef.current += 1;
      setVoiceState("idle");
    }
  }, [setVoiceState, stopRecording]);

  const start = useCallback(() => {
    if (stateRef.current !== "idle") return;
    // Без HTTPS (или в браузере без MediaRecorder) не молчим, а объясняем причину
    const reason = currentVoiceUnavailableReason();
    if (reason) {
      onErrorRef.current(reason);
      return;
    }
    void startRecording();
  }, [startRecording]);

  const toggle = useCallback(() => {
    if (stateRef.current === "idle") {
      start();
    } else if (stateRef.current === "recording") {
      stopRecording(false);
    }
  }, [start, stopRecording]);

  // Escape отменяет запись
  useEffect(() => {
    if (state !== "recording") return;
    const handler = (event: KeyboardEvent) => {
      if (event.key === "Escape") cancel();
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, [state, cancel]);

  // Уборка при размонтировании: остановить запись, микрофон и анализатор
  useEffect(() => {
    return () => {
      discardRef.current = true;
      requestIdRef.current += 1;
      if (pollRef.current !== null) {
        clearInterval(pollRef.current);
        pollRef.current = null;
      }
      const recorder = recorderRef.current;
      if (recorder && recorder.state !== "inactive") {
        recorder.onstop = null;
        recorder.ondataavailable = null;
        try {
          recorder.stop();
        } catch {
          // Рекордер уже остановлен браузером
        }
      }
      if (audioContextRef.current) {
        void audioContextRef.current.close().catch(() => {});
        audioContextRef.current = null;
      }
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((track) => track.stop());
        streamRef.current = null;
      }
    };
  }, []);

  return { state, supported, unavailableReason, toggle, start, cancel };
}
