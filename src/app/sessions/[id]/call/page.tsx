"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import {
  AlertCircle, ArrowLeft, ArrowRight, Check, CheckCircle2, CircleHelp, Clock3, FileText, LoaderCircle, Mic, MicOff,
  PhoneOff, ShieldCheck, Sparkles, UserRound, Users, Video, VideoOff, Volume2, VolumeX, X,
} from "lucide-react";
import { getLogger, LogLevel, LoggerNames, Room, RoomEvent, setLogLevel, Track, type Participant, type RemoteParticipant } from "livekit-client";
import { getSupabaseBrowserClient } from "@/lib/supabase-browser";
import { Brand } from "@/components/brand";
import { openWorkspaceGuide } from "@/components/workspace-guide";
import { participantMatchesUser } from "@/lib/calls/participants";
import { callDispositionAfterDisconnect } from "@/lib/calls/disconnect";
import { decodeTinaStatus, encodeTinaRequest, TINA_REQUEST_TOPIC, TINA_STATUS_TOPIC, type TinaRequestAction } from "@/lib/calls/tina-control";
import { createTinaSpeechDetector, type SpeechRecognitionConstructor } from "@/lib/calls/speech-intents";

type CallRow = { id: string; session_id: string; created_by: string; room_name: string; status: "active" | "ended" | "failed" };
type Draft = { id: string; summary: string; open_questions: string[]; model: string; generated_at: string };
type Member = { user_id: string; display_name: string; role: "owner" | "member" };
type Task = {
  id: string; owner_user_id: string | null; owner_name: string; task: string; due_text: string | null; evidence: string;
  certainty: "explicit" | "inferred" | "unclear"; review_state: "unconfirmed" | "confirmed" | "corrected";
};
function tokenHeaders(token: string) { return { "Content-Type": "application/json", Authorization: `Bearer ${token}` }; }
function isTina(participant: Participant) {
  const name = participant.name?.toLocaleLowerCase() ?? "";
  return participant.identity === "samepage-tina" || name.includes("tina") || name.includes("executive assistant");
}

function VideoTile({ participant, local = false, tina = false, currentSpeaker = false }: { participant: Participant; local?: boolean; tina?: boolean; currentSpeaker?: boolean }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const audioRef = useRef<HTMLAudioElement>(null);
  const cameraTrack = participant.getTrackPublication(Track.Source.Camera)?.track;
  const audioTrack = participant.getTrackPublication(Track.Source.Microphone)?.track;
  const name = tina ? "Executive Assistant Tina" : local ? `${participant.name || "You"} · you` : participant.name || "Teammate";

  useEffect(() => {
    const element = videoRef.current;
    if (!cameraTrack || !element) return;
    cameraTrack.attach(element);
    return () => { cameraTrack.detach(element); };
  }, [cameraTrack]);
  useEffect(() => {
    const element = audioRef.current;
    if (!audioTrack || !element || local) return;
    audioTrack.attach(element);
    return () => { audioTrack.detach(element); };
  }, [audioTrack, local]);

  return <article className={`call-tile ${tina ? "call-tile-tina" : ""} ${currentSpeaker ? "call-tile-speaking" : ""}`}>
    {!tina && cameraTrack ? <video className="call-video" ref={videoRef} autoPlay playsInline muted={local} aria-label={`${name} camera`}/> : <div className={`call-avatar-scene ${tina ? "tina-avatar-scene" : ""}`}>
      {tina ? <div className="tina-orbit"><span className="tina-orbit-core"><Sparkles size={27}/></span><i/><i/><i/></div> : <span className="call-initials">{(participant.name || "?").split(/\s+/).slice(0, 2).map((word) => word[0]).join("").toUpperCase()}</span>}
      {!tina && <span className="call-camera-off">Camera off</span>}
    </div>}
    {!local && <audio ref={audioRef} autoPlay/>}
    <div className="call-tile-label"><span className={`call-speaking-indicator ${currentSpeaker ? "visible" : ""}`}/><strong>{name}</strong><span>{tina ? <span className="tina-listening"><span/> AI</span> : participant.getTrackPublication(Track.Source.Microphone)?.isMuted ? <MicOff size={13}/> : <Mic size={13}/>}</span></div>
  </article>;
}

export default function TeamCallPage() {
  const params = useParams<{ id: string }>();
  const search = useSearchParams();
  const router = useRouter();
  const sessionId = typeof params.id === "string" ? params.id : "";
  const callId = search.get("callId") ?? "";
  const client = getSupabaseBrowserClient();
  const roomRef = useRef<Room | null>(null);
  const pendingTinaRequests = useRef(new Map<string, { finish: (success: boolean) => void; timeout: number }>());
  const finalBriefingCompleteRef = useRef(false);
  const finalBriefingRequestRef = useRef<Promise<boolean> | null>(null);
  const pendingVoiceIntentRef = useRef<TinaRequestAction | null>(null);
  const speechDetectionControlRef = useRef<{ start: () => void; stop: () => void } | null>(null);
  const ringbackRef = useRef<HTMLAudioElement | null>(null);
  const [userId, setUserId] = useState("");
  const [title, setTitle] = useState("Team call");
  const [call, setCall] = useState<CallRow | null>(null);
  const [members, setMembers] = useState<Member[]>([]);
  const [participants, setParticipants] = useState<RemoteParticipant[]>([]);
  const [activeSpeaker, setActiveSpeaker] = useState("");
  const [state, setState] = useState<"loading" | "consent" | "connecting" | "live" | "ended" | "error">("loading");
  const [consentAccepted, setConsentAccepted] = useState(false);
  const [consentChecked, setConsentChecked] = useState(false);
  const [error, setError] = useState("");
  const [deviceNotice, setDeviceNotice] = useState("");
  const [micOn, setMicOn] = useState(false);
  const [cameraOn, setCameraOn] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [projectId, setProjectId] = useState("");
  const [tasks, setTasks] = useState<Task[]>([]);
  const [notesWaiting, setNotesWaiting] = useState(false);
  const [savingTask, setSavingTask] = useState("");
  const [editingTaskId, setEditingTaskId] = useState("");
  const [editValues, setEditValues] = useState<{ task: string; dueText: string; ownerUserId: string }>({ task: "", dueText: "", ownerUserId: "" });
  const [notice, setNotice] = useState("");
  const [tinaMissing, setTinaMissing] = useState(false);
  const [tinaRetrying, setTinaRetrying] = useState(false);
  const [tinaMessage, setTinaMessage] = useState("");
  const [tinaRequestPending, setTinaRequestPending] = useState<TinaRequestAction | "">("");
  const [finalBriefingComplete, setFinalBriefingComplete] = useState(false);
  const [ringbackMuted, setRingbackMuted] = useState(false);
  const [ringbackBlocked, setRingbackBlocked] = useState(false);
  const [voiceDetection, setVoiceDetection] = useState<"starting" | "ready" | "unavailable">("starting");
  const [reconnectAttempt, setReconnectAttempt] = useState(0);

  const currentMember = members.find((member) => member.user_id === userId);
  const isHost = currentMember?.role === "owner";
  const canEndForEveryone = Boolean(call && (call.created_by === userId || isHost));
  const canEndForEveryoneRef = useRef(false);
  canEndForEveryoneRef.current = canEndForEveryone;
  const humans = useMemo(() => participants.filter((participant) => !isTina(participant)), [participants]);
  const tina = useMemo(() => participants.find(isTina), [participants]);
  const connectedCount = humans.length + (state === "live" ? 1 : 0);
  const isCallerWaiting = state === "live" && call?.created_by === userId && humans.length === 0;

  const refreshParticipants = useCallback((room: Room) => {
    const remote = [...room.remoteParticipants.values()];
    setParticipants(remote);
    if (remote.some(isTina)) {
      setTinaMissing(false);
      setTinaRetrying(false);
      setTinaMessage("");
    }
    const speakers = room.activeSpeakers.filter((speaker) => !isTina(speaker));
    setActiveSpeaker(speakers[0]?.identity ?? "");
  }, []);

  useEffect(() => {
    const audio = ringbackRef.current;
    if (!audio) return;
    if (!isCallerWaiting || ringbackMuted) {
      audio.pause(); audio.currentTime = 0;
      return;
    }
    audio.volume = 0.22;
    setRingbackBlocked(false);
    void audio.play().catch(() => setRingbackBlocked(true));
    return () => { audio.pause(); audio.currentTime = 0; };
  }, [isCallerWaiting, ringbackMuted, call?.id]);

  const fetchReview = useCallback(async (id: string) => {
    if (!client || !sessionId) return false;
    const [draftResult, taskResult, projectResult] = await Promise.all([
      client.from("call_task_drafts").select("id,summary,open_questions,model,generated_at").eq("call_id", id).maybeSingle(),
      client.from("call_tasks").select("id,owner_user_id,owner_name,task,due_text,evidence,certainty,review_state").eq("call_id", id).order("created_at"),
      client.from("projects").select("id").eq("source_session_id", sessionId).maybeSingle(),
    ]);
    if (draftResult.error || taskResult.error) return false;
    if (projectResult.data?.id) setProjectId(projectResult.data.id);
    if (!draftResult.data) return false;
    setDraft(draftResult.data as Draft);
    setTasks((taskResult.data ?? []) as Task[]);
    setNotesWaiting(false);
    return true;
  }, [client, sessionId]);

  const reconnectTina = useCallback(async () => {
    if (!client || !callId) return;
    setTinaRetrying(true);
    setTinaMissing(false);
    setTinaMessage("");
    try {
      const { data: authState } = await client.auth.getSession();
      const token = authState.session?.access_token;
      if (!token) throw new Error("Your sign-in expired. Sign in again to reconnect Tina.");
      const response = await fetch(`/api/calls/${callId}/tina`, { method: "POST", headers: tokenHeaders(token) });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "SamePage could not reconnect Tina.");
      if (result.status === "connected") setTinaMessage("Tina is already in the room.");
      else setTinaMessage("SamePage is reconnecting Tina. You can keep talking.");
    } catch (caught) {
      setTinaMessage(caught instanceof Error ? caught.message : "SamePage could not reconnect Tina yet.");
    } finally {
      setTinaRetrying(false);
    }
  }, [client, callId]);

  function requestTina(action: TinaRequestAction, source: "button" | "voice" = "button"): Promise<boolean> {
    const room = roomRef.current;
    if (!room || ![...room.remoteParticipants.values()].some(isTina)) {
      setTinaMessage("Tina is not connected yet. Keep the call open and try again when she joins.");
      return Promise.resolve(false);
    }
    setError("");
    setTinaRequestPending(action);
    setTinaMessage(action === "final-briefing" ? "Tina is preparing her final readback. The call will stay open so the team can correct her." : "Tina is listening to the request and preparing her readback.");
    const requestId = crypto.randomUUID();

    return new Promise<boolean>((resolve) => {
      let settled = false;
      const finish = (success: boolean) => {
        if (settled) return;
        settled = true;
        const pending = pendingTinaRequests.current.get(requestId);
        if (pending) window.clearTimeout(pending.timeout);
        pendingTinaRequests.current.delete(requestId);
        setTinaRequestPending("");
        if (!success) setTinaMessage("Tina could not finish that reply. Keep the call open and try again.");
        resolve(success);
      };
      const timeout = window.setTimeout(() => finish(false), 45_000);
      pendingTinaRequests.current.set(requestId, { finish, timeout });
      void room.localParticipant.publishData(
        encodeTinaRequest({ type: "request", requestId, action, ...(source === "voice" ? { source } : {}) }),
        { reliable: true, topic: TINA_REQUEST_TOPIC },
      ).catch(() => finish(false));
    });
  }

  function requestFinalBriefingOnce(source: "button" | "voice" = "button"): Promise<boolean> {
    if (finalBriefingCompleteRef.current) return Promise.resolve(true);
    if (finalBriefingRequestRef.current) return finalBriefingRequestRef.current;
    const request = requestTina("final-briefing", source).finally(() => {
      if (finalBriefingRequestRef.current === request) finalBriefingRequestRef.current = null;
    });
    finalBriefingRequestRef.current = request;
    return request;
  }

  useEffect(() => {
    if (process.env.NODE_ENV !== "development") return;
    const original = console.error;
    const engineLogLevel = getLogger(LoggerNames.Engine).getLevel() as LogLevel;
    const filtered = (...args: Parameters<typeof console.error>) => {
      const message = args.filter((value): value is string => typeof value === "string").join(" ");
      if (message.includes("DataChannel error on lossy: User-Initiated Abort")) {
        console.debug("LiveKit closed its non-reliable data channel; the audio/video call can continue.");
        return;
      }
      original.apply(console, args);
    };
    console.error = filtered;
    setLogLevel(engineLogLevel, LoggerNames.Engine);
    return () => {
      if (console.error === filtered) console.error = original;
      setLogLevel(engineLogLevel, LoggerNames.Engine);
    };
  }, []);

  useEffect(() => {
    if (!client || !sessionId || !callId) { setError("This call link is incomplete."); setState("error"); return; }
    let disposed = false;
    let pollId: number | undefined;
    let tinaTimer: number | undefined;
    let draftWaitTimeoutId: number | undefined;
    const waitForDraft = () => {
      setNotesWaiting(true);
      if (draftWaitTimeoutId) window.clearTimeout(draftWaitTimeoutId);
      draftWaitTimeoutId = window.setTimeout(() => setNotesWaiting(false), 45_000);
    };
    let tinaRetryTimer: number | undefined;
    let speechDetector: ReturnType<typeof createTinaSpeechDetector> | null = null;
    const stopSpeechDetection = () => {
      speechDetector?.stop();
    };
    const startSpeechDetection = () => {
      if (speechDetector) { speechDetector.start(); return; }
      const speechWindow = window as Window & {
        SpeechRecognition?: SpeechRecognitionConstructor;
        webkitSpeechRecognition?: SpeechRecognitionConstructor;
      };
      const SpeechRecognition = speechWindow.SpeechRecognition ?? speechWindow.webkitSpeechRecognition;
      speechDetector = createTinaSpeechDetector(SpeechRecognition, navigator.language, (action, transcript) => {
        if (action === "final-briefing" && finalBriefingCompleteRef.current) return;
        console.info(`[SamePage] Detected a Tina ${action === "final-briefing" ? "sign-off" : "callout"} voice request (${transcript.length} characters).`);
        const room = roomRef.current;
        if (!room || ![...room.remoteParticipants.values()].some(isTina)) {
          pendingVoiceIntentRef.current = action;
          setTinaMessage("Tina is joining. SamePage will pass your request to her as soon as she arrives.");
          if (canEndForEveryoneRef.current) void reconnectTina();
          return;
        }
        if (action === "final-briefing") {
          setSavingTask("final-briefing");
          void requestFinalBriefingOnce("voice").finally(() => setSavingTask((current) => current === "final-briefing" ? "" : current));
        } else {
          void requestTina("quiz", "voice");
        }
      }, (available) => setVoiceDetection(available ? "ready" : "unavailable"));
      speechDetector.start();
    };
    speechDetectionControlRef.current = { start: startSpeechDetection, stop: stopSpeechDetection };
    const initialize = async () => {
      setState("loading"); setError("");
      const { data: authState } = await client.auth.getSession();
      const token = authState.session?.access_token;
      if (!token) { router.replace(`/auth?next=${encodeURIComponent(`/sessions/${sessionId}/call?callId=${callId}`)}`); return; }
      setUserId(authState.session!.user.id);
      const [callResult, sessionResult, memberResult] = await Promise.all([
        client.from("call_sessions").select("id,session_id,created_by,room_name,status").eq("id", callId).eq("session_id", sessionId).maybeSingle(),
        client.from("sessions").select("title").eq("id", sessionId).maybeSingle(),
        client.from("session_members").select("user_id,display_name,role").eq("session_id", sessionId).order("joined_at"),
      ]);
      if (disposed) return;
      if (callResult.error || !callResult.data || sessionResult.error || !sessionResult.data || memberResult.error) {
        setError("This call is unavailable to your account. Go back to the session and try again."); setState("error"); return;
      }
      setCall(callResult.data as CallRow); setTitle(sessionResult.data.title); setMembers((memberResult.data ?? []) as Member[]);
      if (callResult.data.status !== "active") {
        setState("ended"); waitForDraft();
        const found = await fetchReview(callId);
        if (!found) pollId = window.setInterval(async () => { if (await fetchReview(callId)) { window.clearInterval(pollId); pollId = undefined; if (draftWaitTimeoutId) window.clearTimeout(draftWaitTimeoutId); } }, 3500);
        else if (draftWaitTimeoutId) window.clearTimeout(draftWaitTimeoutId);
        return;
      }
      if (!consentAccepted) { setState("consent"); return; }
      setState("connecting");
      try {
        const tokenResponse = await fetch(`/api/calls/${callId}/token`, { method: "POST", headers: tokenHeaders(token) });
        const credentials = await tokenResponse.json();
        if (!tokenResponse.ok) throw new Error(credentials.error ?? "SamePage could not join the call.");
        const room = new Room({ adaptiveStream: true, dynacast: true, publishDefaults: { simulcast: true } });
        roomRef.current = room;
        room.on(RoomEvent.ParticipantConnected, (participant) => {
          refreshParticipants(room);
          if (!isTina(participant)) return;
          const queuedIntent = pendingVoiceIntentRef.current;
          if (!queuedIntent) return;
          pendingVoiceIntentRef.current = null;
          if (queuedIntent === "final-briefing") {
            setSavingTask("final-briefing");
            void requestFinalBriefingOnce("voice").finally(() => setSavingTask((current) => current === "final-briefing" ? "" : current));
          } else {
            void requestTina("quiz", "voice");
          }
        });
        room.on(RoomEvent.ParticipantDisconnected, () => refreshParticipants(room));
        room.on(RoomEvent.TrackSubscribed, () => refreshParticipants(room));
        room.on(RoomEvent.TrackUnsubscribed, () => refreshParticipants(room));
        room.on(RoomEvent.TrackMuted, () => refreshParticipants(room));
        room.on(RoomEvent.TrackUnmuted, () => refreshParticipants(room));
        room.on(RoomEvent.ActiveSpeakersChanged, () => refreshParticipants(room));
        room.on(RoomEvent.DataReceived, (payload, participant, _kind, topic) => {
          if (topic !== TINA_STATUS_TOPIC || !participant || !isTina(participant)) return;
          const status = decodeTinaStatus(payload);
          if (!status) return;
          if (status.action === "final-briefing" && status.type === "complete") {
            finalBriefingCompleteRef.current = true;
            setFinalBriefingComplete(true);
          }
          if (status.type === "started") {
            setTinaMessage(status.action === "final-briefing" ? "Tina is giving the final readback…" : "Tina is answering the team…");
          }
          if (status.type === "complete") {
            setTinaMessage(status.action === "final-briefing" ? "Tina finished the readback. Correct anything you need, then end the call when the team is ready." : "Tina finished her readback.");
            pendingTinaRequests.current.get(status.requestId)?.finish(true);
          }
          if (status.type === "failed") {
            setTinaMessage(status.message ?? "Tina could not finish that reply. Keep the call open and try again.");
            pendingTinaRequests.current.get(status.requestId)?.finish(false);
          }
        });
        room.on(RoomEvent.Disconnected, () => {
          stopSpeechDetection();
          if (disposed) return;
          void (async () => {
            try {
              const { data, error: statusError } = await client.from("call_sessions").select("status").eq("id", callId).maybeSingle();
              if (disposed) return;
              if (callDispositionAfterDisconnect(data?.status, Boolean(statusError)) === "reconnect") {
                setError(statusError ? "Your connection to the room dropped. Check your connection and try rejoining." : data?.status === "active" ? "Your connection to the room dropped, but the team call is still active. Rejoin to continue." : "Your connection dropped before SamePage could confirm the call status. Try rejoining.");
                setState("error");
                return;
              }
              setState("ended");
              setNotesWaiting(true);
              await fetchReview(callId);
            } catch {
              if (!disposed) {
              setError("Your connection to the room dropped. Check your connection and try rejoining.");
              setState("error");
              }
            }
          })();
        });
        await room.connect(credentials.serverUrl, credentials.token, { autoSubscribe: true });
        if (disposed) { await room.disconnect(); return; }
        setState("live"); refreshParticipants(room);
        let microphoneReady = false;
        try { await room.localParticipant.setMicrophoneEnabled(true); setMicOn(true); microphoneReady = true; }
        catch { setDeviceNotice("Your microphone is off. Check browser permissions or use the mic button to retry."); }
        if (microphoneReady) startSpeechDetection();
        else setVoiceDetection("unavailable");
        try { await room.localParticipant.setCameraEnabled(true); setCameraOn(true); }
        catch { setDeviceNotice("Your camera is off. Check browser permissions or use the camera button to retry."); }
        if (callResult.data.created_by === authState.session!.user.id) {
          tinaRetryTimer = window.setTimeout(() => {
            const hasTina = [...room.remoteParticipants.values()].some(isTina);
            if (!hasTina && !disposed) void reconnectTina();
          }, 7_000);
        }
        tinaTimer = window.setTimeout(() => {
          const hasTina = [...room.remoteParticipants.values()].some(isTina);
          if (!hasTina && !disposed) setTinaMissing(true);
        }, 20_000);
      } catch (caught) {
        if (!disposed) { setError(caught instanceof Error ? caught.message : "SamePage could not connect to this call."); setState("error"); }
      }

      pollId = window.setInterval(async () => {
        const { data: latest } = await client.from("call_sessions").select("status").eq("id", callId).maybeSingle();
        if (latest?.status && latest.status !== "active") {
          setCall((previous) => previous ? { ...previous, status: latest.status as CallRow["status"] } : previous);
          setState("ended"); waitForDraft(); const found = await fetchReview(callId);
          await roomRef.current?.disconnect();
          if (found) { window.clearInterval(pollId); pollId = undefined; if (draftWaitTimeoutId) window.clearTimeout(draftWaitTimeoutId); }
        } else if (latest?.status === "active") {
          await fetchReview(callId);
        }
      }, 3500);
    };
    void initialize();
    return () => {
      disposed = true;
      if (pollId) window.clearInterval(pollId);
      if (draftWaitTimeoutId) window.clearTimeout(draftWaitTimeoutId);
      if (tinaTimer) window.clearTimeout(tinaTimer);
      if (tinaRetryTimer) window.clearTimeout(tinaRetryTimer);
      stopSpeechDetection();
      if (speechDetectionControlRef.current?.stop === stopSpeechDetection) speechDetectionControlRef.current = null;
      speechDetector = null;
      const room = roomRef.current; roomRef.current = null;
      if (room) void room.disconnect();
    };
  }, [client, sessionId, callId, router, refreshParticipants, fetchReview, reconnectTina, consentAccepted, reconnectAttempt]);

  useEffect(() => () => {
    for (const pending of pendingTinaRequests.current.values()) {
      window.clearTimeout(pending.timeout);
    }
    pendingTinaRequests.current.clear();
  }, []);

  async function toggleMic() {
    const room = roomRef.current; if (!room) return;
    setDeviceNotice("");
    try {
      await room.localParticipant.setMicrophoneEnabled(!micOn);
      setMicOn(!micOn);
      if (micOn) speechDetectionControlRef.current?.stop();
      else speechDetectionControlRef.current?.start();
    }
    catch { setDeviceNotice("The microphone is unavailable. Check your browser’s permission for SamePage."); }
  }

  async function toggleCamera() {
    const room = roomRef.current; if (!room) return;
    setDeviceNotice("");
    try { await room.localParticipant.setCameraEnabled(!cameraOn); setCameraOn(!cameraOn); }
    catch { setDeviceNotice("The camera is unavailable. Check your browser’s permission for SamePage."); }
  }

  async function leaveCall() {
    const room = roomRef.current;
    if (room && !finalBriefingCompleteRef.current) {
      if (!tina) {
        setTinaMessage("Tina needs to join before the call can end. SamePage is reconnecting her now.");
        if (canEndForEveryone) void reconnectTina();
        return;
      }
      setSavingTask("final-briefing");
      const completed = await requestFinalBriefingOnce();
      setSavingTask("");
      if (!completed) return;
      return;
    }
    if (room && !canEndForEveryone) {
      await room.disconnect(); roomRef.current = null; router.replace(`/sessions/${sessionId}`); return;
    }
    if (room && canEndForEveryone && call) {
      const { data: authState } = await client!.auth.getSession();
      const token = authState.session?.access_token;
      if (token) {
        setSavingTask("end-call");
        try {
          const response = await fetch(`/api/calls/${call.id}/end`, { method: "POST", headers: tokenHeaders(token) });
          const result = await response.json();
          if (!response.ok) throw new Error(result.error ?? "The call could not be ended.");
          if (result.projectId) setProjectId(result.projectId);
        } catch (caught) { setError(caught instanceof Error ? caught.message : "The call could not be ended."); setSavingTask(""); return; }
        setSavingTask("");
      }
    }
    await room?.disconnect(); roomRef.current = null; setState("ended"); setNotesWaiting(true);
    if (call) await fetchReview(call.id);
  }

  async function reviewTask(taskId: string, action: "confirm" | "claim" | "correct", payload?: { task: string; dueText: string | null; ownerUserId: string | null }) {
    const { data: authState } = await client!.auth.getSession();
    const token = authState.session?.access_token;
    if (!token) { setError("Your sign-in expired. Sign in again to review Tina’s notes."); return; }
    setSavingTask(taskId); setError(""); setNotice("");
    try {
      const response = await fetch(`/api/calls/tasks/${taskId}`, {
        method: "PATCH", headers: tokenHeaders(token), body: JSON.stringify({ action, ...payload }),
      });
      const result = await response.json();
      if (!response.ok) throw new Error(result.error ?? "The task review could not be saved.");
      setTasks((previous) => previous.map((item) => item.id === taskId ? result.task as Task : item));
      setEditingTaskId(""); setNotice(action === "confirm" ? "Your confirmation is saved." : action === "claim" ? "You claimed this task. It is now confirmed." : "Your correction is saved for the team.");
    } catch (caught) { setError(caught instanceof Error ? caught.message : "The task review could not be saved."); }
    finally { setSavingTask(""); }
  }

  function beginEdit(task: Task) {
    setEditingTaskId(task.id);
    setEditValues({ task: task.task, dueText: task.due_text ?? "", ownerUserId: task.owner_user_id ?? "" });
  }

  const localParticipant = roomRef.current?.localParticipant;

  return <main className="call-page">
    <header className="call-topbar">
      <Link className="call-back" href={`/sessions/${sessionId}`} aria-label="Back to team session"><ArrowLeft size={17}/></Link>
      <Brand href={`/sessions/${sessionId}`}/>
      <span className="call-top-divider"/>
      <div className="call-heading"><strong>{title}</strong><span>{state === "live" ? "Private team call" : state === "ended" ? "Call notes" : state === "error" ? "Connection issue" : state === "consent" ? "Review before joining" : "Connecting to your room"}</span></div>
      <div className="call-top-spacer"/>
      {state === "live" && <><span className="call-secure-pill"><ShieldCheck size={13}/> Private room</span><span className="call-duration-dot"/> <span className="call-member-count"><Users size={14}/> {connectedCount}</span></>}
      <button type="button" className="topbar-help" onClick={openWorkspaceGuide} aria-label="Open the SamePage guide"><CircleHelp size={18}/></button>
      <Link className="call-session-link" href={`/sessions/${sessionId}`}>Session details</Link>
    </header>

    {state === "loading" || state === "connecting" ? <section className="call-centered-state"><span className="call-loading-orb"><LoaderCircle className="spinner" size={22}/></span><h1>{state === "connecting" ? "Joining the room…" : "Opening your team call…"}</h1><p>SamePage is checking your session access and preparing the private room.</p></section> : null}
    {state === "error" && <section className="call-centered-state"><span className="call-error-orb"><AlertCircle size={23}/></span><h1>We couldn’t open this call</h1><p>{error}</p><div className="row" style={{justifyContent:"center",gap:10,flexWrap:"wrap"}}><button className="btn btn-primary" onClick={() => setReconnectAttempt((attempt) => attempt + 1)}><Video size={14}/> Try rejoining</button><Link className="btn btn-quiet" href={`/sessions/${sessionId}`}><ArrowLeft size={14}/> Back to the session</Link></div></section>}

    {state === "consent" && <section className="call-consent-wrap"><article className="call-consent-card"><span className="call-consent-icon"><ShieldCheck size={20}/></span><span className="eyebrow"><span className="eyebrow-dot"/> Before you join</span><h1>A clear heads-up about Tina</h1><p className="call-consent-lede">Your mic and camera are shared with teammates in this private LiveKit room. When Tina is connected, your voice is also streamed to Google Gemini Live so she can respond and prepare a task draft.</p><div className="call-consent-details"><div><CheckCircle2 size={15}/><span><strong>SamePage doesn’t record the call</strong><small>SamePage saves Tina’s task draft and review status, not the full call audio or transcript.</small></span></div><div><CircleHelp size={15}/><span><strong>Google processes audio for Tina</strong><small>Google’s free Gemini API tier may use submitted data to improve its products. Avoid sensitive information unless your team has reviewed the applicable Google terms.</small></span></div><div><Users size={15}/><span><strong>Every teammate sees this notice</strong><small>Each person joins on their own. Tina’s proposed tasks stay unconfirmed until the team reviews them.</small></span></div></div><label className="call-consent-check"><input type="checkbox" checked={consentChecked} onChange={(event) => setConsentChecked(event.target.checked)}/><span>I understand my voice is sent to Google when Tina is in the room.</span></label><div className="row" style={{justifyContent:"space-between",gap:12,flexWrap:"wrap",marginTop:17}}><Link href={`/sessions/${sessionId}`} className="btn btn-quiet"><ArrowLeft size={14}/> Back to session</Link><button className="btn btn-primary" disabled={!consentChecked} onClick={() => setConsentAccepted(true)}>Join the call <Video size={14}/></button></div></article></section>}

    {state === "live" && call && <div className="call-workspace">
      <section className="call-stage-column">
        <div className="call-room-heading"><div><span className="eyebrow"><span className="eyebrow-dot"/> SamePage team room</span><h1>{title}</h1><p>Talk openly. Tina only speaks when someone calls on her or asks one last clarification at sign-off.</p></div><div className="call-room-live"><span/> LIVE</div></div>
        <div className={`call-video-grid ${humans.length >= 3 ? "call-video-grid-wide" : ""}`}>
          {localParticipant && <VideoTile key={localParticipant.identity} participant={localParticipant} local currentSpeaker={activeSpeaker === localParticipant.identity}/>}
          {humans.map((participant) => <VideoTile key={participant.identity} participant={participant} currentSpeaker={activeSpeaker === participant.identity}/>)}
          {tina ? <VideoTile key={tina.identity} participant={tina} tina currentSpeaker={activeSpeaker === tina.identity}/> : <article className="call-tile call-tile-tina call-tina-pending"><div className="call-avatar-scene tina-avatar-scene"><div className="tina-orbit"><span className="tina-orbit-core"><Sparkles size={27}/></span><i/><i/><i/></div></div><div className="call-tile-label"><span className="call-speaking-indicator"/><strong>Executive Assistant Tina</strong><span className="tina-pending-label">Joining</span></div></article>}
          {state === "live" && humans.length === 0 && <div className="call-waiting-overlay" role="status">
            {isCallerWaiting && <audio ref={ringbackRef} src="/audio/samepage-call-ringtone.wav" loop preload="auto" aria-hidden="true"/>}
            <Users size={16}/> <span>{isCallerWaiting ? "Calling your team · waiting for someone to join" : "Waiting for teammates to join"}</span>
            {isCallerWaiting && <button className="call-ringback-toggle" onClick={() => {
              const audio = ringbackRef.current;
              if (!audio) return;
              if (audio.paused) {
                audio.volume = 0.22;
                void audio.play().then(() => { setRingbackBlocked(false); setRingbackMuted(false); }).catch(() => setRingbackBlocked(true));
              } else {
                audio.pause(); audio.currentTime = 0; setRingbackMuted(true);
              }
            }} aria-label={ringbackBlocked ? "Play call ringback" : ringbackMuted ? "Play call ringback" : "Silence call ringback"}>
              {ringbackBlocked || ringbackMuted ? <Volume2 size={13}/> : <VolumeX size={13}/>}
              {ringbackBlocked ? "Enable sound" : ringbackMuted ? "Sound off" : "Silence"}
            </button>}
          </div>}
        </div>
        {tinaMissing && <div className="call-worker-note" role="status"><CircleHelp size={15}/><span><strong>Tina is taking longer to connect.</strong> SamePage is trying again. You can keep talking while she reconnects.{tinaMessage ? ` ${tinaMessage}` : ""}</span>{canEndForEveryone && <button className="btn btn-quiet btn-small" onClick={() => void reconnectTina()} disabled={tinaRetrying}>{tinaRetrying ? <LoaderCircle size={13} className="spinner"/> : <Sparkles size={13}/>} Try again</button>}</div>}
        {!tinaMissing && tinaMessage && <div className="call-worker-note" role="status"><Sparkles size={15}/><span>{tinaMessage}</span></div>}
        {deviceNotice && <div className="call-device-notice" role="status"><AlertCircle size={14}/>{deviceNotice}<button onClick={() => setDeviceNotice("")} aria-label="Dismiss"><X size={13}/></button></div>}
        <div className="call-controls-wrap">
          <div className="call-controls">
            <button className={`call-control ${micOn ? "" : "call-control-off"}`} onClick={toggleMic} aria-label={micOn ? "Mute microphone" : "Turn on microphone"}>{micOn ? <Mic size={17}/> : <MicOff size={17}/>}<span>{micOn ? "Mute" : "Unmute"}</span></button>
            <button className={`call-control ${cameraOn ? "" : "call-control-off"}`} onClick={toggleCamera} aria-label={cameraOn ? "Turn camera off" : "Turn camera on"}>{cameraOn ? <Video size={17}/> : <VideoOff size={17}/>}<span>{cameraOn ? "Stop video" : "Start video"}</span></button>
            <span className="call-controls-divider"/>
            <button className="call-control call-tina-control" onClick={() => void requestTina("quiz")} disabled={!tina || Boolean(tinaRequestPending)} aria-label="Call on Tina" aria-busy={tinaRequestPending === "quiz"}>{tinaRequestPending === "quiz" ? <LoaderCircle size={17} className="spinner"/> : <Sparkles size={17}/>}<span>{tinaRequestPending === "quiz" ? "Tina is speaking" : "Ask Tina"}</span></button>
            <span className="call-controls-spacer"/>
            <button className="call-leave-button" onClick={leaveCall} disabled={savingTask === "end-call" || savingTask === "final-briefing"}>{savingTask === "end-call" || savingTask === "final-briefing" ? <LoaderCircle size={16} className="spinner"/> : <PhoneOff size={16}/>}<span>{savingTask === "final-briefing" ? "Tina is finishing…" : finalBriefingComplete ? canEndForEveryone ? "End call now" : "Leave now" : canEndForEveryone ? "End call" : "Leave"}</span></button>
          </div>
          <p className="call-controls-caption"><Volume2 size={12}/> {!micOn || voiceDetection === "unavailable" ? "Use Ask Tina to ask a question or get the final readback." : "Say “Tina, quiz us” to call her. If someone says goodbye, she’ll give her final readback before you leave."}</p>
        </div>
      </section>

      <aside className="call-side-panel">
        <section className="call-side-section">
          <div className="call-side-title"><h2>In the room</h2><span>{connectedCount}</span></div>
          <div className="call-participant-list">
            {members.map((member) => {
              const person = participants.find((participant) => participantMatchesUser(participant, member.user_id));
              const isYou = member.user_id === userId;
              return <div className="call-participant" key={member.user_id}><span className={`call-participant-avatar ${person && activeSpeaker === person.identity ? "speaking" : ""}`}>{member.display_name.split(/\s+/).slice(0, 2).map((part) => part[0]?.toUpperCase()).join("")}</span><span><strong>{member.display_name}{isYou ? " · you" : ""}</strong><small>{person ? "Connected" : "Invited"}</small></span><span className="call-participant-state">{person?.getTrackPublication(Track.Source.Microphone)?.isMuted ? <MicOff size={13}/> : person ? <Mic size={13}/> : <Clock3 size={13}/>}</span></div>;
            })}
            <div className="call-participant call-participant-tina"><span className="call-participant-avatar tina-small-avatar"><Sparkles size={14}/></span><span><strong>Executive Assistant Tina</strong><small>{tina ? "Listening when addressed" : tinaMissing ? "Not connected" : "Connecting"}</small></span><span className="call-participant-state"><span className={`tina-status-dot ${tina ? "active" : ""}`}/></span></div>
          </div>
        </section>
        <section className="call-tina-card"><div className="call-tina-card-top"><span className="call-tina-card-icon"><Sparkles size={16}/></span><span className="call-tina-status">{tina ? "READY WHEN CALLED" : "ASSISTANT"}</span></div><h2>Tina is here to clarify.</h2><p>Ask her to repeat what she heard, then let each person confirm or correct their work. She won’t call anything agreed on her own.</p><div className="call-tina-card-voice"><span className="voice-bars"><i/><i/><i/><i/><i/></span> Gemini Live · Leda voice</div></section>
        <section className="call-privacy-card"><ShieldCheck size={16}/><div><strong>SamePage saves only Tina’s task draft</strong><p>Google Gemini provides Tina’s live voice, and your browser may process speech to detect Tina callouts and goodbyes. SamePage does not store call recordings or the full transcript.</p></div></section>
      </aside>
    </div>}

    {state === "ended" && <section className="call-review-page">
      <div className="call-review-back"><Link href={`/sessions/${sessionId}`}><ArrowLeft size={14}/> Back to session</Link><span className="status-pill">Call ended</span></div>
      <div className="call-review-heading"><span className="call-review-icon"><FileText size={19}/></span><div><span className="eyebrow"><span className="eyebrow-dot"/> After the conversation</span><h1>Tina’s task draft</h1><p>Review what Tina heard. Correct it or confirm each task before it becomes a team commitment.</p></div></div>
      {projectId && <div className="call-project-ready"><div><strong>Your project workspace is ready</strong><span>Review the shared task list and add progress updates with Tina.</span></div><Link href={`/projects/${projectId}`} className="btn btn-primary btn-small">Open project <ArrowRight size={13}/></Link></div>}
      {error && <div className="inline-error" role="alert">{error}</div>}
      {notice && <div className="inline-success" role="status">{notice}</div>}
      {notesWaiting && !draft && <div className="call-draft-loading"><span className="call-loading-orb"><LoaderCircle className="spinner" size={20}/></span><div><strong>Tina is preparing the review draft</strong><p>She’s organizing the conversation into tasks the team can check. This usually takes a few seconds.</p></div></div>}
      {!notesWaiting && !draft && <div className="call-draft-loading"><span className="call-error-orb"><CircleHelp size={20}/></span><div><strong>No task draft was saved</strong><p>The review draft did not arrive. SamePage did not save a call recording; you can start another call from the session.</p><Link href={`/sessions/${sessionId}`} className="btn btn-quiet btn-small" style={{marginTop:8}}>Return to session</Link></div></div>}
      {draft && <>
        <section className="call-summary-card"><div className="call-summary-label"><Sparkles size={14}/> TINA’S READBACK</div><p>{draft.summary}</p></section>
        {draft.open_questions.length > 0 && <section className="call-questions-card"><div className="call-side-title"><h2>Still worth clarifying</h2><span>{draft.open_questions.length}</span></div><ul>{draft.open_questions.map((question, index) => <li key={index}><CircleHelp size={14}/>{question}</li>)}</ul></section>}
        <div className="call-task-heading"><div><h2>Possible team tasks</h2><p>These remain drafts until people confirm them.</p></div><span className="status-pill amber">{tasks.filter((task) => task.review_state === "unconfirmed").length} to review</span></div>
        {tasks.length === 0 ? <div className="call-no-tasks"><CheckCircle2 size={19}/><div><strong>No clear tasks to confirm</strong><p>Tina didn’t hear a specific task with enough evidence to put on the list.</p></div></div> : <div className="call-task-list">
          {tasks.map((task) => <article className="call-task-card" key={task.id}>
            <div className="call-task-card-top"><div className="call-task-owner"><span className="call-participant-avatar">{task.owner_name === "Unassigned" ? <UserRound size={14}/> : task.owner_name.split(/\s+/).slice(0,2).map((part) => part[0]?.toUpperCase()).join("")}</span><strong>{task.owner_name}</strong></div><div className="row" style={{gap:7,flexWrap:"wrap"}}><span className={`status-pill ${task.certainty === "explicit" ? "green" : task.certainty === "inferred" ? "amber" : ""}`}>{task.certainty === "explicit" ? "Said clearly" : task.certainty === "inferred" ? "Tina inferred" : "Unclear"}</span><span className={`status-pill ${task.review_state === "confirmed" ? "green" : task.review_state === "corrected" ? "purple" : "amber"}`}>{task.review_state === "confirmed" ? "Confirmed" : task.review_state === "corrected" ? "Corrected" : "Unconfirmed"}</span></div></div>
            {editingTaskId === task.id ? <div className="call-task-edit">
              <label>Task<input className="input" maxLength={700} value={editValues.task} onChange={(event) => setEditValues({ ...editValues, task: event.target.value })}/></label>
              <div className="call-task-edit-grid"><label>Owner<select className="input" value={editValues.ownerUserId} onChange={(event) => setEditValues({ ...editValues, ownerUserId: event.target.value })}><option value="">Unassigned</option>{members.map((member) => <option value={member.user_id} key={member.user_id}>{member.display_name}</option>)}</select></label><label>Due date or milestone<input className="input" maxLength={200} value={editValues.dueText} onChange={(event) => setEditValues({ ...editValues, dueText: event.target.value })} placeholder="Leave blank if none was agreed"/></label></div>
              <div className="row"><button className="btn btn-primary btn-small" onClick={() => void reviewTask(task.id, "correct", { task: editValues.task.trim(), dueText: editValues.dueText.trim() || null, ownerUserId: editValues.ownerUserId || null })} disabled={savingTask === task.id}><Check size={13}/> Save correction</button><button className="btn btn-quiet btn-small" onClick={() => setEditingTaskId("")}><X size={13}/> Cancel</button></div>
            </div> : <><p className="call-task-text">{task.task}</p>{task.due_text && <p className="call-task-due"><Clock3 size={13}/> {task.due_text}</p>}{task.evidence && <blockquote className="call-task-evidence">“{task.evidence}”</blockquote>}
              <div className="call-task-actions">{task.review_state === "unconfirmed" && <>{task.owner_user_id === userId && <button className="btn btn-primary btn-small" onClick={() => void reviewTask(task.id, "confirm")} disabled={savingTask === task.id}>{savingTask === task.id ? <LoaderCircle size={13} className="spinner"/> : <Check size={13}/>} Confirm this is mine</button>}{!task.owner_user_id && <button className="btn btn-primary btn-small" onClick={() => void reviewTask(task.id, "claim")} disabled={savingTask === task.id}><Check size={13}/> I’ll take this</button>}{isHost && <button className="btn btn-quiet btn-small" onClick={() => beginEdit(task)}><FileText size={13}/> Correct task</button>}</>}{task.review_state !== "unconfirmed" && <span className="call-reviewed-by"><CheckCircle2 size={13}/> Reviewed by {task.owner_user_id === userId ? "you" : task.review_state === "corrected" && isHost ? "the host" : "a teammate"}</span>}{isHost && task.review_state !== "unconfirmed" && <button className="btn btn-quiet btn-small" onClick={() => beginEdit(task)}>Edit again</button>}</div>
            </>}
          </article>)}
        </div>}
        <div className="call-review-foot"><ShieldCheck size={14}/> A task becomes a team commitment only after the people involved confirm or correct it.</div>
      </>}
    </section>}
  </main>;
}
