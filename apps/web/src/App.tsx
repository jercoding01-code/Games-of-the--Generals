import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  APP_NAME,
  COLOR_INFO,
  DEFAULT_COLORS,
  DEFAULT_FLAGS,
  DEFAULT_TURN_SECONDS,
  EMOTE_COOLDOWN_MS,
  TURN_TIMER_OPTIONS,
  applyMove,
  concede,
  createGame,
  isColorId,
  isFlagId,
  legalMoves,
  other,
  pickDistinctColor,
  viewFor,
  type ColorId,
  type EmoteId,
  type EndReason,
  type FlagId,
  type GameState,
  type Placement,
  type Player,
  type PlayerView,
  type Rank,
  type Square,
  type TurnTimerOption,
} from '@generals/engine';
import { Board } from './components/Board.js';
import { ColorPicker } from './components/ColorPicker.js';
import { ConcedeModal } from './components/ConcedeModal.js';
import { EmoteBar } from './components/EmoteBar.js';
import { FeedbackModal } from './components/FeedbackModal.js';
import { FlagArt } from './components/FlagArt.js';
import { FlagPicker } from './components/FlagPicker.js';
import { GameOverPanel } from './components/GameOverPanel.js';
import { GuideModal } from './components/GuideModal.js';
import { PieceTile } from './components/PieceTile.js';
import {
  SetupGrid,
  createEmptySetupGrid,
  placementsToGrid,
} from './components/SetupGrid.js';
import { TimerBadge } from './components/TimerBadge.js';
import {
  buildInviteUrl,
  clashOutcomeForViewer,
  describeLast,
  flagRaceNote,
  soundKindForView,
} from './lib/helpers.js';
import { playSound } from './lib/sound.js';
import {
  fetchPublicStats,
  trackLocalMatchFinish,
  trackLocalMatchStart,
  trackVisitOncePerSession,
  type FeedbackSentiment,
  type PublicStatsResponse,
} from './net/api.js';
import type { RoomPhase } from './net/protocol.js';
import {
  clearStoredSession,
  getSocket,
  loadStoredSession,
  saveStoredSession,
} from './net/socket.js';

type ThemeMode = 'system' | 'light' | 'dark';
type ModalKind = 'none' | 'guide' | 'concede' | 'feedback';

interface OnlineMatch {
  phase: RoomPhase;
  roomCode: string;
  matchId: number;
  seat: Player;
  rejoinToken: string;
  turnSeconds: TurnTimerOption;
  turnDeadline: number | null;
  names: [string, string];
  flags: [FlagId, FlagId];
  colors: [ColorId, ColorId];
  ready: [boolean, boolean];
  setupGrid: (Rank | null)[][];
  view: PlayerView | null;
  endWinner: Player | null;
  endReason: EndReason | null;
  rematchVotes: [boolean, boolean];
  opponentConnected: boolean;
  reconnectDeadline: number | null;
}

interface LocalHandover {
  to: Player;
  kicker: string;
  heading: string;
  body: string;
  button: string;
  then: 'setup' | 'play';
}

interface LocalMatch {
  phase: 'setup' | 'handover' | 'play' | 'over';
  game: GameState | null;
  setups: [Placement[] | null, Placement[] | null];
  flags: [FlagId, FlagId];
  colors: [ColorId, ColorId];
  setupFor: Player;
  setupGrid: (Rank | null)[][];
  handover: LocalHandover | null;
  viewer: Player;
  moved: boolean;
}

const LOCAL_NAMES: [string, string] = ['Player 1', 'Player 2'];

function readInitialInviteCode(): string {
  if (typeof window === 'undefined') return '';
  const param = new URLSearchParams(window.location.search).get('room') ?? '';
  return param.trim().toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
}

function readStoredNickname(): string {
  try {
    return localStorage.getItem('generals.nickname') ?? '';
  } catch {
    return '';
  }
}

function readStoredTheme(): ThemeMode {
  try {
    const val = localStorage.getItem('generals.theme');
    if (val === 'light' || val === 'dark' || val === 'system') return val;
  } catch {
    // ignore
  }
  return 'system';
}

function readStoredFlag(): FlagId {
  try {
    const val = localStorage.getItem('generals.flag');
    if (isFlagId(val)) return val;
  } catch {
    // ignore
  }
  return DEFAULT_FLAGS[0];
}

function readStoredColor(): ColorId {
  try {
    const val = localStorage.getItem('generals.color');
    if (isColorId(val)) return val;
  } catch {
    // ignore
  }
  return DEFAULT_COLORS[0];
}

function readStoredSound(): boolean {
  try {
    const val = localStorage.getItem('generals.sound');
    if (val === 'false') return false;
  } catch {
    // ignore
  }
  return true;
}

export function App() {
  const [theme, setTheme] = useState<ThemeMode>(readStoredTheme);
  const [soundEnabled, setSoundEnabled] = useState<boolean>(readStoredSound);
  const [modal, setModal] = useState<ModalKind>('none');
  const [nickname, setNickname] = useState<string>(readStoredNickname);
  const [myFlag, setMyFlag] = useState<FlagId>(readStoredFlag);
  const [myColor, setMyColor] = useState<ColorId>(readStoredColor);
  const [turnSeconds, setTurnSeconds] = useState<TurnTimerOption>(DEFAULT_TURN_SECONDS);
  const [joinCode, setJoinCode] = useState<string>(readInitialInviteCode);
  const [socketConnected, setSocketConnected] = useState<boolean>(false);
  const [bannerError, setBannerError] = useState<string>('');
  const [copiedNotice, setCopiedNotice] = useState<string>('');
  const [publicStats, setPublicStats] = useState<PublicStatsResponse | null>(null);
  const [feedbackPreset, setFeedbackPreset] = useState<FeedbackSentiment | null>(null);

  const [online, setOnline] = useState<OnlineMatch | null>(null);
  const [local, setLocal] = useState<LocalMatch | null>(null);
  const [selected, setSelected] = useState<Square | null>(null);

  const [muted, setMuted] = useState<boolean>(false);
  const [cooldownUntil, setCooldownUntil] = useState<number>(0);
  const [lastEmote, setLastEmote] = useState<{ senderName: string; text: string; id: number } | null>(
    null,
  );

  // Sync theme to document root.
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'system') {
      delete root.dataset.theme;
    } else {
      root.dataset.theme = theme;
    }
    try {
      localStorage.setItem('generals.theme', theme);
    } catch {
      // ignore
    }
  }, [theme]);

  // Persist nickname and flag convenience.
  useEffect(() => {
    try {
      localStorage.setItem('generals.nickname', nickname);
    } catch {
      // ignore
    }
  }, [nickname]);

  useEffect(() => {
    try {
      localStorage.setItem('generals.flag', myFlag);
    } catch {
      // ignore
    }
  }, [myFlag]);

  useEffect(() => {
    try {
      localStorage.setItem('generals.color', myColor);
    } catch {
      // ignore
    }
  }, [myColor]);

  // Apply chosen military colors as live CSS tokens across all pieces, badges, and banners.
  const activeColors: [ColorId, ColorId] = online
    ? online.colors
    : local
      ? local.colors
      : [myColor, pickDistinctColor(DEFAULT_COLORS[1], myColor)];

  useEffect(() => {
    const rootStyle = document.documentElement.style;
    const c0 = COLOR_INFO[activeColors[0]];
    const c1 = COLOR_INFO[activeColors[1]];
    rootStyle.setProperty('--p0', c0.hex);
    rootStyle.setProperty('--p0-dim', c0.dim);
    rootStyle.setProperty('--p1', c1.hex);
    rootStyle.setProperty('--p1-dim', c1.dim);
  }, [activeColors]);

  useEffect(() => {
    try {
      localStorage.setItem('generals.sound', String(soundEnabled));
    } catch {
      // ignore
    }
  }, [soundEnabled]);

  // Track unique browser session visits and keep lobby player stats fresh.
  useEffect(() => {
    trackVisitOncePerSession();
  }, []);

  useEffect(() => {
    if (online || local) return;
    let active = true;
    const refresh = () => {
      void fetchPublicStats().then((stats) => {
        if (active && stats) setPublicStats(stats);
      });
    };
    refresh();
    const timer = window.setInterval(refresh, 30_000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [online, local]);

  function openFeedback(preset: FeedbackSentiment | null = null) {
    setFeedbackPreset(preset);
    setModal('feedback');
  }

  // Attach Socket.IO event handlers for multi-device online play.
  useEffect(() => {
    const socket = getSocket();
    setSocketConnected(socket.connected);

    const tryAutoRejoin = () => {
      const saved = loadStoredSession();
      if (saved) {
        socket.emit('rejoin', { roomCode: saved.roomCode, rejoinToken: saved.rejoinToken });
      }
    };

    const onConnect = () => {
      setSocketConnected(true);
      tryAutoRejoin();
    };

    const onDisconnect = () => {
      setSocketConnected(false);
    };

    const onRoomCreated = (p: {
      roomCode: string;
      matchId: number;
      seat: Player;
      rejoinToken: string;
      turnSeconds: TurnTimerOption;
      nickname: string;
      flagId: FlagId;
      colorId: ColorId;
    }) => {
      setBannerError('');
      setLocal(null);
      setSelected(null);
      saveStoredSession({
        roomCode: p.roomCode,
        matchId: p.matchId,
        seat: p.seat,
        rejoinToken: p.rejoinToken,
        nickname: p.nickname,
      });
      setOnline({
        phase: 'waiting',
        roomCode: p.roomCode,
        matchId: p.matchId,
        seat: p.seat,
        rejoinToken: p.rejoinToken,
        turnSeconds: p.turnSeconds,
        turnDeadline: null,
        names: [p.nickname, 'Waiting...'],
        flags: [p.flagId, DEFAULT_FLAGS[1]],
        colors: [p.colorId, pickDistinctColor(DEFAULT_COLORS[1], p.colorId)],
        ready: [false, false],
        setupGrid: createEmptySetupGrid(),
        view: null,
        endWinner: null,
        endReason: null,
        rematchVotes: [false, false],
        opponentConnected: true,
        reconnectDeadline: null,
      });
    };

    const onRoomJoined = (p: {
      roomCode: string;
      matchId: number;
      seat: Player;
      rejoinToken: string;
      turnSeconds: TurnTimerOption;
      phase: RoomPhase;
      players: [string, string | null];
      flags: [FlagId, FlagId | null];
      colors: [ColorId, ColorId | null];
      ready: [boolean, boolean];
    }) => {
      setBannerError('');
      setLocal(null);
      setSelected(null);
      const myNick = p.players[p.seat] ?? `Player ${p.seat + 1}`;
      saveStoredSession({
        roomCode: p.roomCode,
        matchId: p.matchId,
        seat: p.seat,
        rejoinToken: p.rejoinToken,
        nickname: myNick,
      });
      setOnline((prev) => ({
        phase: p.phase,
        roomCode: p.roomCode,
        matchId: p.matchId,
        seat: p.seat,
        rejoinToken: p.rejoinToken,
        turnSeconds: p.turnSeconds,
        turnDeadline: prev?.roomCode === p.roomCode ? prev.turnDeadline : null,
        names: [p.players[0], p.players[1] ?? 'Waiting...'],
        flags: [p.flags[0], p.flags[1] ?? DEFAULT_FLAGS[1]],
        colors: [p.colors[0], p.colors[1] ?? pickDistinctColor(DEFAULT_COLORS[1], p.colors[0])],
        ready: p.ready,
        setupGrid:
          prev && prev.roomCode === p.roomCode && prev.matchId === p.matchId
            ? prev.setupGrid
            : createEmptySetupGrid(),
        view: prev?.roomCode === p.roomCode ? prev.view : null,
        endWinner: prev?.roomCode === p.roomCode ? prev.endWinner : null,
        endReason: prev?.roomCode === p.roomCode ? prev.endReason : null,
        rematchVotes: [false, false],
        opponentConnected: true,
        reconnectDeadline: null,
      }));
    };

    const onMatchFound = (p: {
      roomCode: string;
      matchId: number;
      opponentNickname: string;
      opponentFlag: FlagId;
      opponentColor: ColorId;
    }) => {
      setOnline((prev) => {
        if (!prev || prev.roomCode !== p.roomCode) return prev;
        const nextNames: [string, string] = [...prev.names];
        const nextFlags: [FlagId, FlagId] = [...prev.flags];
        const nextColors: [ColorId, ColorId] = [...prev.colors];
        nextNames[other(prev.seat)] = p.opponentNickname;
        nextFlags[other(prev.seat)] = p.opponentFlag;
        nextColors[other(prev.seat)] = p.opponentColor;
        return {
          ...prev,
          phase: 'setup',
          names: nextNames,
          flags: nextFlags,
          colors: nextColors,
        };
      });
    };

    const onRoomFlags = (p: { roomCode: string; flags: [FlagId, FlagId | null] }) => {
      setOnline((prev) => {
        if (!prev || prev.roomCode !== p.roomCode) return prev;
        return {
          ...prev,
          flags: [p.flags[0], p.flags[1] ?? prev.flags[1]],
        };
      });
    };

    const onRoomColors = (p: { roomCode: string; colors: [ColorId, ColorId | null] }) => {
      setOnline((prev) => {
        if (!prev || prev.roomCode !== p.roomCode) return prev;
        return {
          ...prev,
          colors: [p.colors[0], p.colors[1] ?? prev.colors[1]],
        };
      });
    };

    const onSetupStatus = (p: {
      roomCode: string;
      matchId: number;
      ready: [boolean, boolean];
      ownPlacements?: Placement[];
    }) => {
      setSelected(null);
      setOnline((prev) => {
        if (!prev || prev.roomCode !== p.roomCode) return prev;
        const isNewMatch = prev.matchId !== p.matchId;
        const nextGrid = p.ownPlacements
          ? placementsToGrid(p.ownPlacements)
          : isNewMatch
            ? createEmptySetupGrid()
            : prev.setupGrid;
        if (isNewMatch) {
          saveStoredSession({
            roomCode: prev.roomCode,
            matchId: p.matchId,
            seat: prev.seat,
            rejoinToken: prev.rejoinToken,
            nickname: prev.names[prev.seat],
          });
        }
        return {
          ...prev,
          matchId: p.matchId,
          phase: 'setup',
          ready: p.ready,
          setupGrid: nextGrid,
          view: isNewMatch ? null : prev.view,
          endWinner: isNewMatch ? null : prev.endWinner,
          endReason: isNewMatch ? null : prev.endReason,
          rematchVotes: [false, false],
          turnDeadline: null,
        };
      });
    };

    const onMatchState = (p: {
      roomCode: string;
      matchId: number;
      seat: Player;
      phase: RoomPhase;
      turnSeconds: TurnTimerOption;
      turnDeadline: number | null;
      players: [string, string];
      flags: [FlagId, FlagId];
      colors: [ColorId, ColorId];
      view: PlayerView;
    }) => {
      setBannerError('');
      setSelected(null);
      setOnline((prev) => ({
        phase: p.phase,
        roomCode: p.roomCode,
        matchId: p.matchId,
        seat: p.seat,
        rejoinToken: prev?.rejoinToken ?? loadStoredSession()?.rejoinToken ?? '',
        turnSeconds: p.turnSeconds,
        turnDeadline: p.turnDeadline,
        names: p.players,
        flags: p.flags,
        colors: p.colors,
        ready: [true, true],
        setupGrid: prev?.setupGrid ?? createEmptySetupGrid(),
        view: p.view,
        endWinner: p.view.winner,
        endReason: p.view.reason,
        rematchVotes: prev?.rematchVotes ?? [false, false],
        opponentConnected: prev?.opponentConnected ?? true,
        reconnectDeadline: prev?.reconnectDeadline ?? null,
      }));
    };

    const onMatchEnd = (p: {
      roomCode: string;
      matchId: number;
      winner: Player | null;
      reason: EndReason;
      view: PlayerView | null;
    }) => {
      setModal('none');
      setSelected(null);
      if (p.reason === 'cancelled') {
        clearStoredSession();
      }
      setOnline((prev) => {
        if (!prev || prev.roomCode !== p.roomCode) return prev;
        return {
          ...prev,
          phase: 'over',
          turnDeadline: null,
          endWinner: p.winner,
          endReason: p.reason,
          view: p.reason === 'cancelled' ? null : p.view ?? prev.view,
        };
      });
    };

    const onOpponentStatus = (p: { connected: boolean; reconnectDeadline: number | null }) => {
      setOnline((prev) =>
        prev
          ? {
              ...prev,
              opponentConnected: p.connected,
              reconnectDeadline: p.reconnectDeadline,
            }
          : prev,
      );
    };

    const onEmote = (p: { fromSeat: Player; emoteId: EmoteId; text: string; sentAt: number }) => {
      setOnline((prev) => {
        if (!prev) return prev;
        setLastEmote({
          senderName: prev.names[p.fromSeat],
          text: p.text,
          id: p.sentAt,
        });
        return prev;
      });
    };

    const onRematchStatus = (p: { votes: [boolean, boolean] }) => {
      setOnline((prev) => (prev ? { ...prev, rematchVotes: p.votes } : prev));
    };

    const onError = (err: { code: string; message: string }) => {
      if (err.code === 'REJOIN_FAILED') {
        clearStoredSession();
        setOnline(null);
      }
      setBannerError(err.message);
    };

    socket.on('connect', onConnect);
    socket.on('disconnect', onDisconnect);
    socket.on('room:created', onRoomCreated);
    socket.on('room:joined', onRoomJoined);
    socket.on('room:flags', onRoomFlags);
    socket.on('room:colors', onRoomColors);
    socket.on('match:found', onMatchFound);
    socket.on('setup:status', onSetupStatus);
    socket.on('match:state', onMatchState);
    socket.on('match:end', onMatchEnd);
    socket.on('opponent:status', onOpponentStatus);
    socket.on('emote', onEmote);
    socket.on('rematch:status', onRematchStatus);
    socket.on('error', onError);

    if (socket.connected) {
      tryAutoRejoin();
    }

    return () => {
      socket.off('connect', onConnect);
      socket.off('disconnect', onDisconnect);
      socket.off('room:created', onRoomCreated);
      socket.off('room:joined', onRoomJoined);
      socket.off('room:flags', onRoomFlags);
      socket.off('room:colors', onRoomColors);
      socket.off('match:found', onMatchFound);
      socket.off('setup:status', onSetupStatus);
      socket.off('match:state', onMatchState);
      socket.off('match:end', onMatchEnd);
      socket.off('opponent:status', onOpponentStatus);
      socket.off('emote', onEmote);
      socket.off('rematch:status', onRematchStatus);
      socket.off('error', onError);
    };
  }, []);

  const cycleTheme = useCallback(() => {
    setTheme((t) => (t === 'system' ? 'light' : t === 'light' ? 'dark' : 'system'));
  }, []);

  const themeLabel =
    theme === 'system' ? 'Theme: Auto' : theme === 'dark' ? 'Theme: Dark' : 'Theme: Light';

  // ---------- Online actions ----------

  function handleCreateRoom() {
    setBannerError('');
    const socket = getSocket();
    socket.emit('room:create', {
      nickname: nickname.trim() || undefined,
      turnSeconds,
      flagId: myFlag,
      colorId: myColor,
    });
  }

  function handleJoinRoom(e: React.FormEvent) {
    e.preventDefault();
    setBannerError('');
    const socket = getSocket();
    socket.emit('room:join', {
      roomCode: joinCode,
      nickname: nickname.trim() || undefined,
      flagId: myFlag,
      colorId: myColor,
    });
  }

  function handleLeaveOnlineRoom() {
    if (online) {
      getSocket().emit('room:leave', { roomCode: online.roomCode });
    }
    clearStoredSession();
    setOnline(null);
    setSelected(null);
    setLastEmote(null);
    setBannerError('');
  }

  function handleCopyText(text: string, label: string) {
    if (navigator.clipboard?.writeText) {
      void navigator.clipboard.writeText(text).then(() => {
        setCopiedNotice(label);
        setTimeout(() => setCopiedNotice(''), 2200);
      });
    }
  }

  function handleOnlineCellTap(r: number, c: number) {
    if (!online || !online.view || online.phase !== 'playing') return;
    const v = online.view;
    if (v.over || v.turn !== online.seat) return;

    const cell = v.board[r][c];
    if (cell && cell.owner === online.seat) {
      setSelected((cur) => (cur && cur.row === r && cur.col === c ? null : { row: r, col: c }));
      return;
    }

    if (selected) {
      const targets = legalMoves(v, selected);
      if (targets.some((m) => m.row === r && m.col === c)) {
        getSocket().emit('move', {
          roomCode: online.roomCode,
          from: selected,
          to: { row: r, col: c },
        });
        setSelected(null);
        return;
      }
    }
    setSelected(null);
  }

  function handleSendEmote(emoteId: EmoteId) {
    if (!online) return;
    getSocket().emit('emote', { roomCode: online.roomCode, emoteId });
    setCooldownUntil(Date.now() + EMOTE_COOLDOWN_MS);
  }

  // ---------- Local pass-and-play actions ----------

  function startLocalGame() {
    clearStoredSession();
    setOnline(null);
    setBannerError('');
    setSelected(null);
    const secondFlag: FlagId = myFlag === DEFAULT_FLAGS[1] ? DEFAULT_FLAGS[0] : DEFAULT_FLAGS[1];
    const secondColor = pickDistinctColor(DEFAULT_COLORS[1], myColor);
    setLocal({
      phase: 'setup',
      game: null,
      setups: [null, null],
      flags: [myFlag, secondFlag],
      colors: [myColor, secondColor],
      setupFor: 0,
      setupGrid: createEmptySetupGrid(),
      handover: null,
      viewer: 0,
      moved: false,
    });
  }

  function handleLocalSetupSubmit(placements: Placement[]) {
    if (!local) return;
    if (local.setupFor === 0) {
      setLocal({
        ...local,
        phase: 'handover',
        setups: [placements, null],
        setupFor: 1,
        setupGrid: createEmptySetupGrid(),
        handover: {
          to: 1,
          kicker: 'Army locked in',
          heading: 'Pass the device to Player 2',
          body: 'Player 1, your army is hidden. Hand the device over without showing the screen.',
          button: "I'm Player 2. Set up my army",
          then: 'setup',
        },
      });
    } else {
      const first: Player = Math.random() < 0.5 ? 0 : 1;
      const game = createGame(local.setups[0]!, placements, first);
      trackLocalMatchStart();
      setLocal({
        ...local,
        phase: 'handover',
        game,
        setups: [local.setups[0], placements],
        handover: {
          to: first,
          kicker: 'Both armies are ready',
          heading: `${LOCAL_NAMES[first]} moves first`,
          body: `A coin toss decided it. Pass the device to ${LOCAL_NAMES[first]}.`,
          button: `I'm ${LOCAL_NAMES[first]}. Show the board`,
          then: 'play',
        },
      });
    }
  }

  function handleLocalHandoverReady() {
    if (!local || !local.handover) return;
    setSelected(null);
    setLocal({
      ...local,
      phase: local.handover.then,
      viewer: local.handover.to,
      moved: false,
    });
  }

  function handleLocalCellTap(r: number, c: number) {
    if (!local || !local.game || local.phase !== 'play') return;
    const g = local.game;
    if (g.over || local.moved) return;

    const cell = g.board[r][c];
    if (cell && cell.owner === g.turn) {
      setSelected((cur) => (cur && cur.row === r && cur.col === c ? null : { row: r, col: c }));
      return;
    }

    if (selected && legalMoves(g, selected).some((m) => m.row === r && m.col === c)) {
      const nextGame = applyMove(g, selected, { row: r, col: c });
      if (nextGame.over) {
        trackLocalMatchFinish(nextGame.moveCount, nextGame.reason ?? undefined);
      }
      setSelected(null);
      setLocal({
        ...local,
        game: nextGame,
        phase: nextGame.over ? 'over' : 'play',
        moved: !nextGame.over,
      });
      return;
    }

    setSelected(null);
  }

  function handleLocalEndTurn() {
    if (!local || !local.game) return;
    const nextPlayer = local.game.turn;
    setSelected(null);
    setLocal({
      ...local,
      phase: 'handover',
      handover: {
        to: nextPlayer,
        kicker: 'Turn finished',
        heading: `Pass the device to ${LOCAL_NAMES[nextPlayer]}`,
        body: `${LOCAL_NAMES[other(nextPlayer)]}, your move is made. Hand the device over without showing the screen.`,
        button: `I'm ${LOCAL_NAMES[nextPlayer]}. Show the board`,
        then: 'play',
      },
    });
  }

  function handleConcedeConfirm() {
    setModal('none');
    if (online) {
      getSocket().emit('concede', { roomCode: online.roomCode });
    } else if (local && local.game && !local.game.over) {
      const ended = concede(local.game, local.viewer);
      trackLocalMatchFinish(ended.moveCount, ended.reason ?? 'concede');
      setLocal({
        ...local,
        game: ended,
        phase: 'over',
      });
    }
  }

  const modalOpen = modal !== 'none';
  const concedeOpponentName = online
    ? online.names[other(online.seat)]
    : local
      ? LOCAL_NAMES[other(local.viewer)]
      : 'Opponent';

  // ---------- Computed active view & targets ----------

  const onlineTargets = useMemo(() => {
    if (!online || online.phase !== 'playing' || !online.view || !selected) return [];
    if (online.view.over || online.view.turn !== online.seat) return [];
    return legalMoves(online.view, selected);
  }, [online, selected]);

  const localView = useMemo(() => {
    if (!local || !local.game) return null;
    return viewFor(local.game, local.viewer);
  }, [local]);

  const localTargets = useMemo(() => {
    if (!local || local.phase !== 'play' || !local.game || local.moved || !selected) return [];
    return legalMoves(local.game, selected);
  }, [local, selected]);

  // Play synthesized sound effects once per move / clash / match completion.
  const lastSoundKeyRef = useRef<string>('');
  const activeSoundView = online?.view ?? localView;
  const activeSoundScope = online
    ? `online:${online.roomCode}:${online.matchId}`
    : local
      ? 'local'
      : '';

  useEffect(() => {
    if (!activeSoundView || !activeSoundScope) {
      lastSoundKeyRef.current = '';
      return;
    }
    const key = `${activeSoundScope}:${activeSoundView.moveCount}:${activeSoundView.over}`;
    if (lastSoundKeyRef.current === key) return;
    lastSoundKeyRef.current = key;
    const fxKind = soundKindForView(activeSoundView);
    if (fxKind) playSound(fxKind, soundEnabled);
  }, [activeSoundScope, activeSoundView, soundEnabled]);

  const toggleSound = useCallback(() => {
    setSoundEnabled((s) => !s);
  }, []);

  const utilityControls = (
    <div className="top-actions">
      <button type="button" className="theme-btn" onClick={toggleSound}>
        {soundEnabled ? 'Sound: On' : 'Sound: Off'}
      </button>
      <button type="button" className="theme-btn" onClick={cycleTheme}>
        {themeLabel}
      </button>
    </div>
  );

  function renderStatusNote(
    v: PlayerView,
    names: [string, string],
    flags: [FlagId, FlagId],
    fallback: string,
  ) {
    const notes = [describeLast(v, names), flagRaceNote(v, names)].filter(Boolean);
    const outcome = clashOutcomeForViewer(v);
    const e = v.lastEvent;

    if (e?.clash && outcome) {
      const opp = other(v.viewer);
      return (
        <div className={`note clash-${outcome}`} aria-live="polite">
          <div className="clash-strip">
            <div className="clash-duel" aria-hidden="true">
              <PieceTile rank={e.yourRank} owner={v.viewer} flagId={flags[v.viewer]} small />
              <span className="clash-vs">VS</span>
              <PieceTile rank={e.opponentRank} owner={opp} flagId={flags[opp]} small />
            </div>
            <span>{notes.join(' ')}</span>
          </div>
        </div>
      );
    }

    return (
      <p className="note" aria-live="polite">
        {notes.length ? notes.join(' ') : fallback}
      </p>
    );
  }

  // ---------- Screen rendering ----------

  function renderMainContent() {
    // 1. LOCAL PASS-AND-PLAY SCREENS
    if (local) {
      if (local.phase === 'handover' && local.handover) {
        const h = local.handover;
        return (
          <div className={`cover p${h.to}`}>
            <div className="cover-in">
              <p className="kicker">{h.kicker}</p>
              <h1 className="cover-head">{h.heading}</h1>
              <p className="cover-body">{h.body}</p>
              <button type="button" className="btn light" onClick={handleLocalHandoverReady}>
                {h.button}
              </button>
              <button
                type="button"
                className="link"
                style={{ color: '#fff', alignSelf: 'flex-start' }}
                onClick={() => setLocal(null)}
              >
                Exit to main menu
              </button>
            </div>
          </div>
        );
      }

      if (local.phase === 'setup') {
        const p = local.setupFor;
        return (
          <div className="wrap">
            <div className="top-row">
              <button type="button" className="link" onClick={() => setLocal(null)}>
                &larr; Menu
              </button>
              {utilityControls}
            </div>
            <SetupGrid
              key={`local-${p}`}
              player={p}
              playerName={LOCAL_NAMES[p]}
              flagId={local.flags[p]}
              onChangeFlag={(f) => {
                const next: [FlagId, FlagId] = [...local.flags];
                next[p] = f;
                setLocal({ ...local, flags: next });
                if (p === 0) setMyFlag(f);
              }}
              colorId={local.colors[p]}
              takenColor={p === 1 ? local.colors[0] : null}
              onChangeColor={(c) => {
                const next: [ColorId, ColorId] = [...local.colors];
                next[p] = c;
                if (p === 0 && next[1] === c) {
                  next[1] = pickDistinctColor(DEFAULT_COLORS[1], c);
                }
                setLocal({ ...local, colors: next });
                if (p === 0) setMyColor(c);
              }}
              grid={local.setupGrid}
              onChangeGrid={(g) => setLocal({ ...local, setupGrid: g })}
              onSubmit={handleLocalSetupSubmit}
              onOpenGuide={() => setModal('guide')}
              hint={`${LOCAL_NAMES[other(p)]}, look away. Tap a piece below, then tap a square.`}
            />
          </div>
        );
      }

      if (local.phase === 'play' && localView) {
        const me = local.viewer;
        const opp = other(me);
        const ownCount = localView.board.flat().filter((c) => c && c.owner === me).length;
        const oppCount = localView.board.flat().filter((c) => c && c.owner === opp).length;

        return (
          <div className="wrap">
            <div className="top-row">
              <span className="room-pill">Local 2-Player</span>
              {utilityControls}
            </div>
            <header className="bar">
              <span className={`pip p${me}`} />
              <FlagArt flagId={local.flags[me]} className="flag-badge" />
              <h2 className="h2">{local.moved ? `${LOCAL_NAMES[me]} moved` : `${LOCAL_NAMES[me]}'s move`}</h2>
              <span className="count">
                You {ownCount} &middot; Enemy {oppCount}
              </span>
            </header>

            {renderStatusNote(
              localView,
              LOCAL_NAMES,
              local.flags,
              'Tap one of your pieces, then tap a highlighted square.',
            )}

            <Board
              view={localView}
              names={LOCAL_NAMES}
              flags={local.flags}
              interactive={!local.moved}
              selected={selected}
              targets={localTargets}
              onSelectCell={handleLocalCellTap}
            />

            {local.moved && local.game && (
              <button type="button" className="btn primary wide" onClick={handleLocalEndTurn}>
                End turn and pass to {LOCAL_NAMES[local.game.turn]}
              </button>
            )}

            <div className="lost">
              <span className="muted">Your pieces out:</span>
              <span className="chips">
                {localView.ownLost.length > 0 ? (
                  localView.ownLost.map((r, i) => (
                    <PieceTile key={i} rank={r} owner={me} flagId={local.flags[me]} small />
                  ))
                ) : (
                  <span className="muted">none</span>
                )}
              </span>
              <span className="muted">
                Enemy out: <b>{localView.enemyLostCount}</b>
              </span>
            </div>

            <div className="row">
              <button type="button" className="btn" onClick={() => setModal('guide')}>
                Ranks &amp; rules
              </button>
              <button type="button" className="btn" onClick={() => setModal('concede')}>
                Concede
              </button>
            </div>
          </div>
        );
      }

      if (local.phase === 'over' && localView && local.game) {
        return (
          <div className="wrap">
            <GameOverPanel
              view={localView}
              winner={local.game.winner}
              reason={local.game.reason}
              names={LOCAL_NAMES}
              flags={local.flags}
              mySeat={local.viewer}
              isOnline={false}
              onPrimaryAction={startLocalGame}
              onMainMenu={() => setLocal(null)}
              onRateFeedback={(s) => openFeedback(s)}
            />
          </div>
        );
      }
    }

    // 2. ONLINE MULTI-DEVICE SCREENS
    if (online) {
      if (online.phase === 'waiting') {
        const inviteUrl = buildInviteUrl(online.roomCode);
        return (
          <div className="wrap">
            <div className="top-row">
              <button type="button" className="link" onClick={handleLeaveOnlineRoom}>
                &larr; Cancel room
              </button>
              {utilityControls}
            </div>

            <section className="card">
              <p className="kicker">Waiting for opponent</p>
              <h2 className="h2">Share this room code</h2>
              <div className="room-code-big" aria-label={`Room code ${online.roomCode}`}>
                {online.roomCode}
              </div>
              <FlagPicker
                value={online.flags[0]}
                onChange={(f) => {
                  setMyFlag(f);
                  getSocket().emit('room:flag', { roomCode: online.roomCode, flagId: f });
                }}
                label="Your flag"
              />
              <ColorPicker
                value={online.colors[0]}
                onChange={(c) => {
                  setMyColor(c);
                  getSocket().emit('room:color', { roomCode: online.roomCode, colorId: c });
                }}
                label="Military color"
              />
              <p className="muted">
                Open this app on a second phone or browser and enter the code above, or share the
                direct invite link. Turn timer:{' '}
                <b>{online.turnSeconds > 0 ? `${online.turnSeconds}s` : 'Off'}</b>.
              </p>
              <div className="row">
                <button
                  type="button"
                  className="btn primary"
                  onClick={() => handleCopyText(inviteUrl, 'Invite link copied!')}
                >
                  Copy invite link
                </button>
                <button
                  type="button"
                  className="btn"
                  onClick={() => handleCopyText(online.roomCode, 'Room code copied!')}
                >
                  Copy code
                </button>
              </div>
              {copiedNotice && (
                <p className="note ok" role="status">
                  {copiedNotice}
                </p>
              )}
            </section>
          </div>
        );
      }

      if (online.phase === 'setup') {
        const myReady = online.ready[online.seat];
        const oppSeat = other(online.seat);
        const oppReady = online.ready[oppSeat];
        return (
          <div className="wrap">
            <div className="top-row">
              <span className="room-pill">
                Room {online.roomCode} &middot; vs{' '}
                <FlagArt flagId={online.flags[oppSeat]} className="flag-badge" />{' '}
                {online.names[oppSeat]}
              </span>
              <button type="button" className="link" onClick={handleLeaveOnlineRoom}>
                Leave room
              </button>
            </div>

            {!online.opponentConnected && (
              <p className="note bad" role="alert">
                {online.names[oppSeat]} disconnected. Waiting to reconnect{' '}
                <TimerBadge deadline={online.reconnectDeadline} turnSeconds={120} />
              </p>
            )}

            <p className="note" aria-live="polite">
              {myReady
                ? `Your army is locked in. Waiting for ${online.names[oppSeat]}...`
                : oppReady
                  ? `${online.names[oppSeat]} is locked in and ready! Finish placing your pieces.`
                  : `Playing vs ${online.names[oppSeat]}. Your ranks stay completely secret.`}
            </p>

            {bannerError && (
              <p className="note bad" role="alert">
                {bannerError}
              </p>
            )}

            <SetupGrid
              key={`online-${online.seat}-${online.matchId}`}
              player={online.seat}
              playerName={online.names[online.seat]}
              flagId={online.flags[online.seat]}
              onChangeFlag={(f) => {
                setMyFlag(f);
                getSocket().emit('room:flag', { roomCode: online.roomCode, flagId: f });
              }}
              colorId={online.colors[online.seat]}
              takenColor={online.colors[oppSeat]}
              onChangeColor={(c) => {
                setMyColor(c);
                getSocket().emit('room:color', { roomCode: online.roomCode, colorId: c });
              }}
              grid={online.setupGrid}
              locked={myReady}
              onChangeGrid={(g) => setOnline({ ...online, setupGrid: g })}
              onSubmit={(placements) =>
                getSocket().emit('setup:submit', { roomCode: online.roomCode, placements })
              }
              onOpenGuide={() => setModal('guide')}
            />

            <EmoteBar
              muted={muted}
              onToggleMute={() => setMuted((m) => !m)}
              onSend={handleSendEmote}
              cooldownUntil={cooldownUntil}
              lastEmote={lastEmote}
            />
          </div>
        );
      }

      if (online.phase === 'playing' && online.view) {
        const v = online.view;
        const me = online.seat;
        const opp = other(me);
        const myTurn = v.turn === me;
        const ownCount = v.board.flat().filter((c) => c && c.owner === me).length;
        const oppCount = v.board.flat().filter((c) => c && c.owner === opp).length;

        return (
          <div className="wrap">
            <div className="top-row">
              <span className="room-pill">Room {online.roomCode}</span>
              <TimerBadge
                deadline={online.turnDeadline}
                turnSeconds={online.turnSeconds}
                label={myTurn ? 'Your clock' : `${online.names[opp]}`}
              />
              {utilityControls}
            </div>

            <header className="bar">
              <span className={`pip p${me}`} />
              <FlagArt flagId={online.flags[me]} className="flag-badge" />
              <h2 className="h2">{myTurn ? 'Your move' : `${online.names[opp]}'s move`}</h2>
              <span className="count">
                You {ownCount} &middot;{' '}
                <FlagArt flagId={online.flags[opp]} className="flag-badge" /> {online.names[opp]}{' '}
                {oppCount}
              </span>
            </header>

            {!socketConnected && (
              <p className="note bad" role="alert">
                Reconnecting to server...
              </p>
            )}

            {!online.opponentConnected && (
              <p className="note bad" role="alert">
                {online.names[opp]} disconnected. Rejoin timer:{' '}
                <TimerBadge deadline={online.reconnectDeadline} turnSeconds={120} />
              </p>
            )}

            {bannerError && (
              <p className="note bad" role="alert">
                {bannerError}
              </p>
            )}

            {renderStatusNote(
              v,
              online.names,
              online.flags,
              myTurn
                ? 'Your turn: tap one of your pieces, then a highlighted square.'
                : `Waiting for ${online.names[opp]} to move...`,
            )}

            <Board
              view={v}
              names={online.names}
              flags={online.flags}
              interactive={myTurn && !v.over}
              selected={selected}
              targets={onlineTargets}
              onSelectCell={handleOnlineCellTap}
            />

            <div className="lost">
              <span className="muted">Your pieces out:</span>
              <span className="chips">
                {v.ownLost.length > 0 ? (
                  v.ownLost.map((r, i) => (
                    <PieceTile key={i} rank={r} owner={me} flagId={online.flags[me]} small />
                  ))
                ) : (
                  <span className="muted">none</span>
                )}
              </span>
              <span className="muted">
                Enemy out: <b>{v.enemyLostCount}</b>
              </span>
            </div>

            <EmoteBar
              muted={muted}
              onToggleMute={() => setMuted((m) => !m)}
              onSend={handleSendEmote}
              cooldownUntil={cooldownUntil}
              lastEmote={lastEmote}
            />

            <div className="row">
              <button type="button" className="btn" onClick={() => setModal('guide')}>
                Ranks &amp; rules
              </button>
              <button type="button" className="btn" onClick={() => setModal('concede')}>
                Concede
              </button>
            </div>
          </div>
        );
      }

      if (online.phase === 'over') {
        const isCancelled = online.endReason === 'cancelled' || online.endWinner === null;
        return (
          <div className="wrap">
            <GameOverPanel
              view={online.view}
              winner={online.endWinner}
              reason={online.endReason}
              names={online.names}
              flags={online.flags}
              mySeat={online.seat}
              isOnline={true}
              rematchVotes={online.rematchVotes}
              opponentConnected={online.opponentConnected}
              onPrimaryAction={() => {
                if (isCancelled || !online.opponentConnected) {
                  handleLeaveOnlineRoom();
                } else {
                  getSocket().emit('match:rematch', { roomCode: online.roomCode });
                }
              }}
              onMainMenu={handleLeaveOnlineRoom}
              onRateFeedback={(s) => openFeedback(s)}
              emoteSlot={
                !isCancelled ? (
                  <EmoteBar
                    muted={muted}
                    onToggleMute={() => setMuted((m) => !m)}
                    onSend={handleSendEmote}
                    cooldownUntil={cooldownUntil}
                    lastEmote={lastEmote}
                  />
                ) : undefined
              }
            />
          </div>
        );
      }
    }

    // 3. MAIN LOBBY / MENU
    return (
      <div className="wrap menu">
        <div className="top-row">
          <p className="kicker">Multi-device &amp; local strategy</p>
          {utilityControls}
        </div>

        <h1 className="title">{APP_NAME}</h1>
        <p className="lead">
          Two hidden armies. You see your ranks, never theirs. Bluff, deduce, and get your Flag
          home.
        </p>

        <div className="demo" aria-hidden="true">
          <PieceTile rank="G5" owner={0} />
          <PieceTile rank={null} owner={1} />
          <PieceTile rank="SPY" owner={0} />
          <PieceTile rank={null} owner={1} />
          <PieceTile rank="PVT" owner={0} />
          <PieceTile rank="FLAG" owner={0} flagId={myFlag} />
        </div>

        {publicStats && (
          <div className="stats-strip" aria-label="Community game stats">
            <span className="stats-item">
              <span className="live-dot" aria-hidden="true" />
              <strong>{publicStats.onlineNow}</strong> online now
            </span>
            <span className="stats-item">
              <strong>{publicStats.uniquePlayers}</strong>{' '}
              {publicStats.uniquePlayers === 1 ? 'player' : 'players'}
            </span>
            <span className="stats-item">
              <strong>{publicStats.totalMatches}</strong>{' '}
              {publicStats.totalMatches === 1 ? 'game' : 'games'} played
            </span>
          </div>
        )}

        {bannerError && (
          <p className="note bad" role="alert">
            {bannerError}
          </p>
        )}

        <section className="card" aria-label="Online play with a friend">
          <div className="top-row">
            <h2 className="h2">Play online (2 devices)</h2>
            <span className="count">{socketConnected ? 'Server connected' : 'Connecting...'}</span>
          </div>

          <label className="field-label">
            Your nickname
            <input
              type="text"
              className="input"
              maxLength={20}
              placeholder="Player nickname"
              value={nickname}
              onChange={(e) => setNickname(e.target.value)}
            />
          </label>

          <FlagPicker value={myFlag} onChange={setMyFlag} label="Your flag" />
          <ColorPicker value={myColor} onChange={setMyColor} label="Military color" />

          <div className="field-label">
            Turn timer
            <div className="seg" role="group" aria-label="Turn timer options">
              {TURN_TIMER_OPTIONS.map((sec) => (
                <button
                  key={sec}
                  type="button"
                  className={`seg-btn${turnSeconds === sec ? ' active' : ''}`}
                  onClick={() => setTurnSeconds(sec)}
                >
                  {sec === 0 ? 'Off' : `${sec}s`}
                </button>
              ))}
            </div>
          </div>

          <button
            type="button"
            className="btn primary wide"
            disabled={!socketConnected}
            onClick={handleCreateRoom}
          >
            Create room
          </button>

          <div className="divider">
            <span>Or join a room</span>
          </div>

          <label className="field-label" htmlFor="join-room-code">
            Enter 6-character room code
          </label>
          <form className="row" onSubmit={handleJoinRoom}>
            <input
              id="join-room-code"
              type="text"
              className="input code"
              aria-label="6-character room code"
              maxLength={6}
              placeholder="E.g. K7M4XP"
              value={joinCode}
              onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
            />
            <button
              type="submit"
              className="btn primary"
              disabled={!socketConnected || joinCode.trim().length < 6}
            >
              Join room
            </button>
          </form>
        </section>

        <section className="card" aria-label="Other options">
          <div className="row">
            <button type="button" className="btn" onClick={startLocalGame}>
              Pass-and-play (1 device)
            </button>
            <button type="button" className="btn" onClick={() => setModal('guide')}>
              Ranks &amp; rules
            </button>
            <button type="button" className="btn" onClick={() => openFeedback(null)}>
              Send feedback
            </button>
          </div>
          <p className="fine">
            Online room codes connect two phones or computers through the authoritative arbiter
            server. Pass-and-play works offline on one device.
          </p>
        </section>
      </div>
    );
  }

  const activeFlag = online
    ? online.flags[online.seat]
    : local
      ? local.flags[local.viewer]
      : myFlag;
  const activeOwner: Player = online ? online.seat : local ? local.viewer : 0;

  return (
    <>
      <main inert={modalOpen}>{renderMainContent()}</main>
      <GuideModal
        open={modal === 'guide'}
        flagId={activeFlag}
        owner={activeOwner}
        onClose={() => setModal('none')}
      />
      <ConcedeModal
        open={modal === 'concede'}
        opponentName={concedeOpponentName}
        onConfirm={handleConcedeConfirm}
        onCancel={() => setModal('none')}
      />
      <FeedbackModal
        open={modal === 'feedback'}
        initialSentiment={feedbackPreset}
        defaultNickname={nickname}
        contextMode={online ? 'online' : local ? 'local' : 'lobby'}
        onClose={() => setModal('none')}
      />
    </>
  );
}
