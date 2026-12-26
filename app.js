import { canonicalJson, GAME_SCHEMA_VERSION, hashValue } from "./src/domain/game-event.ts";
import { LocalGameRepository, createLocalEnvelope } from "./src/persistence/local-game-repository.ts";
import { FirestoreGameRepository } from "./src/persistence/firestore-game-repository.ts";
import { SyncCoordinator } from "./src/sync/sync-coordinator.ts";
import { createLogger } from "./src/infrastructure/logger.ts";
import { AuthService, isDurableAccount } from "./src/auth/auth-service.ts";
import { UserGameRepository } from "./src/auth/user-game-repository.ts";
import { discoverLocalGameSummaries } from "./src/auth/local-game-library.ts";
import { SEAT_MODEL_VERSION, defaultPlayerNames, normalizeSeatState, participantSeat } from "./src/domain/seats.ts";

// State and convention defaults
const DEFAULT_CLOTH_OPACITY = 100;
const DEFAULT_TEXT_BACKDROP_OPACITY = 100;
const DEFAULT_TEXT_BACKDROP_SHADOW = false;

const state = {
  gameTitle: "",
  convention: "Сочи",
  poolTarget: 20,
  initialPoolTarget: 20,
  raspassLevel: 0,
  themeColor: "#2b313a",
  buttonTextColor: "#ffffff",
  headerButtonColor: "#2b313a",
  headerButtonTextColor: "#ffffff",
  headerTextColor: "#23282f",
  headerColor: "#ffffff",
  backgroundColor: "#ffffff",
  tableColor: "#ffffff",
  clothColor: "#ffffff",
  fieldTextColor: "#18202a",
  clothOpacity: DEFAULT_CLOTH_OPACITY,
  textBackdropColor: "#ffffff",
  textBackdropOpacity: DEFAULT_TEXT_BACKDROP_OPACITY,
  textBackdropShadow: DEFAULT_TEXT_BACKDROP_SHADOW,
  lineColor: "#3f454a",
  appearanceMode: "light",
  scoreCountingMode: "live",
  scoresCalculated: true,
  poolClosingMode: "each",
  players: defaultPlayerNames(3),
  pool: [0, 0, 0],
  mountain: [0, 0, 0],
  whists: [
    [0, 0, 0],
    [0, 0, 0],
    [0, 0, 0],
  ],
  scoreLog: null,
  lastScoreDelta: [0, 0, 0],
  lastChanged: null,
  history: [],
  customConventions: [],
  gameId: null,
  remoteUpdatedAt: null,
  lifecycleStatus: "active",
  completedAt: null,
  seatModelVersion: SEAT_MODEL_VERSION,
  seats: [],
  participants: [],
  seatAssignments: [],
  creatorParticipantId: null,
  scoringRecordCount: 0,
  conventionStatsId: "standard:sochi",
};

const STANDARD_CONVENTIONS = {
  "Сочи": {
    name: "Сочи",
    game6: 2,
    game7: 4,
    game8: 6,
    game9: 8,
    game10: 10,
    gamePenaltyMultiplier: 1,
    whistTrickMultiplier: 1,
    whistPenaltyMultiplier: 1,
    declarerRemizWhistMode: "gentleman",
    whistResponsibility: "half",
    raspassProgression: "6",
    raspassExitProgression: "6",
    raspassExitCondition: "game",
    raspassZeroTricksPoolPoints: 1,
    raspassScoringMode: "mountain",
    gameWinWriteMode: "pool",
    raspassTalonMode: "standard",
    underThreeLoss: false,
    misereExitsRaspass: false,
    greedyWhist: "no",
    restingTalonPool: "no",
    restingRaspassMountain: "no",
    whistShortfallDistribution: "whisters",
    whistRequirementMode: "together",
    minWhist6: 4,
    minWhist7: 2,
    minWhist8: 1,
    minWhist9: 1,
    minWhist10: 0,
    poolUnit: 10,
    mountainUnit: 10,
    notes: "",
  },
  "Питер": {
    name: "Питер",
    game6: 2,
    game7: 4,
    game8: 6,
    game9: 8,
    game10: 10,
    gamePenaltyMultiplier: 1,
    whistTrickMultiplier: 2,
    whistPenaltyMultiplier: 1,
    declarerRemizWhistMode: "greedy",
    whistResponsibility: "half",
    raspassProgression: "6-7-8",
    raspassExitProgression: "6-7",
    raspassExitCondition: "one-whister-no-penalty",
    raspassZeroTricksPoolPoints: 1,
    raspassScoringMode: "mountain",
    gameWinWriteMode: "pool",
    raspassTalonMode: "standard",
    underThreeLoss: false,
    misereExitsRaspass: false,
    greedyWhist: "yes",
    restingTalonPool: "no",
    restingRaspassMountain: "no",
    whistShortfallDistribution: "whisters",
    whistRequirementMode: "together",
    minWhist6: 4,
    minWhist7: 2,
    minWhist8: 1,
    minWhist9: 1,
    minWhist10: 0,
    poolUnit: 20,
    mountainUnit: 10,
    notes: "",
  },
  "Ростов": {
    name: "Ростов",
    game6: 2,
    game7: 4,
    game8: 6,
    game9: 8,
    game10: 10,
    gamePenaltyMultiplier: 1,
    whistTrickMultiplier: 1,
    whistPenaltyMultiplier: 1,
    declarerRemizWhistMode: "gentleman",
    whistResponsibility: "half",
    raspassProgression: "6",
    raspassExitProgression: "6",
    raspassExitCondition: "game",
    raspassZeroTricksPoolPoints: 0,
    raspassScoringMode: "rostov-whist",
    gameWinWriteMode: "mountain-first",
    raspassTalonMode: "closed",
    underThreeLoss: false,
    misereExitsRaspass: false,
    greedyWhist: "no",
    restingTalonPool: "no",
    restingRaspassMountain: "no",
    whistShortfallDistribution: "whisters",
    whistRequirementMode: "together",
    minWhist6: 4,
    minWhist7: 2,
    minWhist8: 1,
    minWhist9: 1,
    minWhist10: 0,
    poolUnit: 10,
    mountainUnit: 10,
    notes: "Ростов: прикуп на распасах не открывается; взявший минимум пишет висты на остальных; успешная игра сначала уменьшает гору.",
  },
};

const FIXED_GAME_VALUES = {
  6: 2,
  7: 4,
  8: 6,
  9: 8,
  10: 10,
};

const AUTOSAVE_KEY = "preferans.autosave.v1";
const SHARED_AUTOSAVE_PREFIX = `${AUTOSAVE_KEY}.shared.`;
const PRIMARY_GAME_ID_KEY = "preferans.autosave.primaryGameId.v1";
const PRIMARY_AUTOSAVE_BACKUP_KEY = "preferans.autosave.primary.v1";
const LAST_SHARED_GAME_ID_KEY = "preferans.autosave.lastSharedGameId.v1";
const APP_ROOT_URL = (() => {
  const url = new URL("./", window.location.href);
  url.search = "";
  url.hash = "";
  return url;
})();
const TABLE_IMAGE_DB_NAME = "preferans.table-image.v1";
const TABLE_IMAGE_STORE = "assets";
const TABLE_IMAGE_KEY = "tableBackground";
const TABLE_IMAGE_MAX_BYTES = 20 * 1024 * 1024;
const TABLE_IMAGE_TYPES = new Set(["image/png", "image/jpeg"]);
const COLOR_PALETTE = [
  "#111827", "#374151", "#6b7280", "#d1d5db", "#ffffff",
  "#ef4444", "#f97316", "#f59e0b", "#eab308", "#84cc16",
  "#22c55e", "#16a34a", "#14b8a6", "#06b6d4", "#0ea5e9",
  "#3b82f6", "#2563eb", "#6366f1", "#8b5cf6", "#a855f7",
  "#d946ef", "#ec4899", "#f43f5e", "#7f1d1d", "#92400e",
  "#365314", "#064e3b", "#164e63", "#1e3a8a", "#581c87", "#831843",
];
const THEME_COLOR_INPUT_IDS = [
  "headerColor", "headerButtonColor", "headerButtonTextColor", "headerTextColor",
  "themeColor", "buttonTextColor", "backgroundColor", "tableColor", "clothColor", "fieldTextColor", "textBackdropColor", "lineColor",
];


let undoStack = [];
let redoStack = [];
let wizardStep = 1;
let wasFullyClosed = false;
let lastRecordOutcome = null;
let autosaveRestoreStatus = "";
let activeSharedGameId = null;
let deferredInstallPrompt = null;
let conventionEditSnapshot = null;
let conventionDraft = null;
let conventionDraftDirty = false;
let pendingAppConfirmation = null;
let pendingRenameGameId = null;
let uiBackGuardUrl = "";
let uiBackGuardInstalled = false;
let uiBackExitInProgress = false;
let remoteDb = null;
let remoteRepository = null;
let syncCoordinator = null;
let lastStagedRemoteState = null;
let restoredSyncMetadata = null;
let localPersistenceQueue = Promise.resolve();
let pendingRemoteCommand = { type: "settings-changed", payload: {} };
let remoteUnsubscribe = null;
let remoteSaveTimer = null;
let applyingRemoteState = false;
let remoteAvailable = false;
let tableImageObjectUrl = "";
let tableImageLoaded = false;
let activePaletteInput = null;
let authService = null;
let userGameRepository = null;
let currentAuthUser = null;
let accountGames = [];
let accountReady = false;
let rememberGameTimer = null;
let seatMoveParticipantId = null;
let seatChooserPromptedGameId = null;
let modularSyncStartPromise = null;
let modularSyncStartGameId = null;
let modularSyncGeneration = 0;
let profileSaveTimer = null;
let accountAuthMode = "sign-in";
let verificationPollTimer = null;
let verificationResendUntil = 0;
let accountSignInInProgress = false;
let newGameSetupSnapshot = null;
let newGameSyncSnapshot = null;
let appViewBeforeOverlay = "home";
let activeAppView = "home";
const appViewHistory = [];
let shouldUnhideCurrentGame = false;
const LOCAL_PARTICIPANT_KEY = "preferans.participant.id.v1";
const localGameRepository = new LocalGameRepository(localStorage, 50);
const logger = createLogger(new URLSearchParams(window.location.search).has("debug"));

function localParticipantId() {
  let value = localStorage.getItem(LOCAL_PARTICIPANT_KEY);
  if (!value) { value = `guest:${crypto.randomUUID()}`; localStorage.setItem(LOCAL_PARTICIPANT_KEY, value); }
  return value;
}

function participantIdentity() {
  const user = currentAuthUser;
  if (isDurableAccount(user)) {
    const fallback = user.email?.split("@")[0] || "Игрок";
    return { id: localParticipantId(), userId: user.uid, name: (user.displayName || fallback).trim().split(/\s+/)[0], avatarUrl: user.photoURL || null };
  }
  return { id: localParticipantId(), userId: null, name: "", avatarUrl: null };
}

function ensureSeatModel(target = state) {
  const normalized = normalizeSeatState(target);
  target.seatModelVersion = SEAT_MODEL_VERSION;
  target.seats = normalized.seats;
  target.participants = normalized.participants;
  target.seatAssignments = normalized.seatAssignments;
  target.scoringRecordCount = Math.max(0, Number(target.scoringRecordCount || 0));
  target.creatorParticipantId ??= null;
  target.seats.forEach((seat) => {
    if (/^Игрок\s+\d+$/i.test(String(target.players[seat.playerIndex] || ""))) target.players[seat.playerIndex] = seat.label;
  });
  return target;
}

function currentParticipant() {
  ensureSeatModel();
  return state.participants.find((item) => item.id === localParticipantId()) || null;
}

function participantForPlayer(index) {
  ensureSeatModel();
  const seat = state.seats.find((item) => item.playerIndex === index);
  const assignment = seat && state.seatAssignments.find((item) => item.seatId === seat.id);
  return assignment?.participantId ? state.participants.find((item) => item.id === assignment.participantId) || null : null;
}

function seatChooserElements() {
  let modal = document.getElementById("seatChooserModal");
  if (!modal) {
    modal = document.createElement("div");
    modal.id = "seatChooserModal";
    modal.className = "modal seat-chooser-modal";
    modal.setAttribute("aria-hidden", "true");
    modal.innerHTML = `<div class="confirm-panel seat-chooser-panel" role="dialog" aria-modal="true" aria-labelledby="seatChooserTitle"><div class="seat-chooser-head"><div><small>Участие в партии</small><h2 id="seatChooserTitle">Выберите сторону</h2></div><button type="button" class="ghost-button icon-button close-button" data-seat-close aria-label="Закрыть"><span class="ui-icon" data-icon="close" aria-hidden="true"></span></button></div><p data-seat-message></p><div class="seat-chooser-list" data-seat-list></div><div class="seat-chooser-actions"><button type="button" class="text-button" data-seat-release hidden>Освободить свою сторону</button><button type="button" class="ghost-button" data-seat-spectator>Наблюдать</button></div></div>`;
    document.body.appendChild(modal);
    modal.querySelector("[data-seat-close]").addEventListener("click", () => setOverlayOpen(modal, false));
    modal.querySelector("[data-seat-spectator]").addEventListener("click", () => setOverlayOpen(modal, false));
    modal.querySelector("[data-seat-release]").addEventListener("click", releaseOwnSeat);
    modal.addEventListener("click", (event) => { if (event.target === modal) setOverlayOpen(modal, false); });
  }
  return { modal, list: modal.querySelector("[data-seat-list]"), message: modal.querySelector("[data-seat-message]"), release: modal.querySelector("[data-seat-release]") };
}

function openSeatChooser(requestedParticipantId = null) {
  if (!gameStarted() || activeAppView !== "game" || state.lifecycleStatus === "completed") return;
  ensureSeatModel();
  const identity = participantIdentity();
  let participant = state.participants.find((item) => item.id === identity.id);
  if (!participant) { participant = { ...identity, joinedAt: Date.now() }; state.participants.push(participant); }
  else if (identity.userId) {
    participant.userId = identity.userId;
    participant.avatarUrl = identity.avatarUrl;
    if (!participant.name) participant.name = identity.name;
  }
  const own = participantSeat(state.seatAssignments, identity.id);
  const creator = state.creatorParticipantId === identity.id;
  const requested = requestedParticipantId && state.participants.find((item) => item.id === requestedParticipantId);
  const movingParticipant = creator && requested ? requested : participant;
  seatMoveParticipantId = movingParticipant.id;
  seatChooserPromptedGameId = state.gameId || "local";
  const movingSeat = participantSeat(state.seatAssignments, movingParticipant.id);
  const canChange = creator || state.scoringRecordCount === 0;
  const ui = seatChooserElements();
  const freeCount = state.seatAssignments.filter((item) => !item.participantId || item.participantId === movingParticipant.id).length;
  ui.message.textContent = creator && movingParticipant.id !== identity.id
    ? `Выберите сторону для ${movingParticipant.name || "участника"}.`
    : freeCount ? (canChange ? "Выберите свободную сторону." : "После первой записи сторону может менять только создатель партии.") : "Свободных сторон нет. Вы можете наблюдать за партией.";
  ui.list.innerHTML = state.seats.map((seat) => {
    const assignment = state.seatAssignments.find((item) => item.seatId === seat.id);
    const occupied = assignment?.participantId && assignment.participantId !== movingParticipant.id;
    const occupant = occupied ? state.participants.find((item) => item.id === assignment.participantId) : null;
    return `<button type="button" data-seat-id="${seat.id}" draggable="${creator && Boolean(assignment?.participantId)}" ${(!creator && occupied) || !canChange ? "disabled" : ""}><strong>${escapeHtml(seat.label)}</strong><span>${occupied ? escapeHtml(occupant?.name || "Занято") : assignment?.participantId === movingParticipant.id ? (movingParticipant.id === identity.id ? "Ваша сторона" : "Текущая сторона") : "Свободно"}</span></button>`;
  }).join("");
  ui.list.querySelectorAll("[data-seat-id]").forEach((button) => button.addEventListener("click", () => claimSeat(button.dataset.seatId)));
  if (creator) bindSeatDragAndDrop(ui.list);
  ui.release.hidden = !movingSeat || !canChange;
  setOverlayOpen(ui.modal, true, ui.list.querySelector("button:not([disabled])") || ui.modal.querySelector("[data-seat-close]"));
}

function seatOccupantsSnapshot() {
  return new Map(state.seatAssignments.map((item) => [item.seatId, item.participantId || null]));
}

// After seats change hands, a seat's name in the pool follows its occupant: the new
// occupant's name, or the side's own label ("Юг", "Запад"…) once it is freed. A name the
// creator typed for the seat (nameLocked) is kept, unless it is just the departing
// occupant's own name.
function syncSeatNamesAfterMove(before) {
  state.seats.forEach((seat) => {
    const assignment = state.seatAssignments.find((item) => item.seatId === seat.id);
    const nowId = assignment?.participantId || null;
    const beforeId = before.get(seat.id) || null;
    const shownName = state.players[seat.playerIndex];
    if (nowId === beforeId) {
      // Repair a free side still showing someone's name from an earlier move.
      const stale = !nowId && !seat.nameLocked && shownName !== seat.label
        && state.participants.some((item) => item.name && item.name === shownName);
      if (stale) state.players[seat.playerIndex] = seat.label;
      return;
    }
    const previous = beforeId && state.participants.find((item) => item.id === beforeId);
    const current = nowId && state.participants.find((item) => item.id === nowId);
    if (seat.nameLocked && !(previous?.name && shownName === previous.name)) return;
    state.players[seat.playerIndex] = current?.name || seat.label;
    seat.nameLocked = false;
  });
}

async function claimSeat(seatId) {
  ensureSeatModel();
  const before = seatOccupantsSnapshot();
  const identity = participantIdentity();
  const movingParticipantId = state.creatorParticipantId === identity.id && seatMoveParticipantId
    ? seatMoveParticipantId
    : identity.id;
  const target = state.seatAssignments.find((item) => item.seatId === seatId);
  const creator = state.creatorParticipantId === identity.id;
  if (!target || (target.participantId && target.participantId !== movingParticipantId && !creator)) return;
  const previous = participantSeat(state.seatAssignments, movingParticipantId);
  const displaced = target.participantId && target.participantId !== movingParticipantId ? target.participantId : null;
  state.seatAssignments.forEach((item) => { if (item.participantId === movingParticipantId) item.participantId = null; });
  target.participantId = movingParticipantId;
  if (displaced && previous) previous.participantId = displaced;
  if (!state.creatorParticipantId) state.creatorParticipantId = identity.id;
  syncSeatNamesAfterMove(before);
  refresh();
  saveAutosavedGame({ type: "seat-claimed", payload: { seatId } });
  await persistCurrentGameBeforeSwitch();
  setOverlayOpen(seatChooserElements().modal, false);
}

function bindSeatDragAndDrop(list) {
  let sourceSeatId = null;
  list.querySelectorAll("[data-seat-id][draggable='true']").forEach((button) => {
    button.addEventListener("dragstart", (event) => { sourceSeatId = button.dataset.seatId; event.dataTransfer.effectAllowed = "move"; button.classList.add("is-dragging"); });
    button.addEventListener("dragend", () => { sourceSeatId = null; button.classList.remove("is-dragging"); });
  });
  list.querySelectorAll("[data-seat-id]").forEach((button) => {
    button.addEventListener("dragover", (event) => { if (sourceSeatId && sourceSeatId !== button.dataset.seatId) { event.preventDefault(); event.dataTransfer.dropEffect = "move"; } });
    button.addEventListener("drop", async (event) => {
      event.preventDefault();
      if (!sourceSeatId || sourceSeatId === button.dataset.seatId) return;
      const source = state.seatAssignments.find((item) => item.seatId === sourceSeatId);
      const target = state.seatAssignments.find((item) => item.seatId === button.dataset.seatId);
      if (!source || !target) return;
      const before = seatOccupantsSnapshot();
      [source.participantId, target.participantId] = [target.participantId || null, source.participantId || null];
      syncSeatNamesAfterMove(before);
      refresh();
      saveAutosavedGame({ type: "seats-reordered", payload: { sourceSeatId, targetSeatId: button.dataset.seatId } });
      await persistCurrentGameBeforeSwitch();
      openSeatChooser();
    });
  });
}

function releaseOwnSeat() {
  ensureSeatModel();
  const assignment = participantSeat(state.seatAssignments, localParticipantId());
  if (!assignment) return;
  const before = seatOccupantsSnapshot();
  assignment.participantId = null;
  syncSeatNamesAfterMove(before);
  setOverlayOpen(seatChooserElements().modal, false);
  refresh();
  saveAutosavedGame({ type: "seat-released", payload: { seatId: assignment.seatId } });
}


const el = {
  appSidebar: document.getElementById("appSidebar"),
  mobileSidebarButton: document.getElementById("mobileSidebarButton"),
  sidebarBackdrop: document.getElementById("sidebarBackdrop"),
  sidebarLogoButton: document.getElementById("sidebarLogoButton"),
  sidebarNewGameButton: document.getElementById("sidebarNewGameButton"),
  homeNewGameButton: document.getElementById("homeNewGameButton"),
  sidebarRulesButton: document.getElementById("sidebarRulesButton"),
  sidebarSettingsButton: document.getElementById("sidebarSettingsButton"),
  sidebarGamesList: document.getElementById("sidebarGamesList"),
  sidebarGamesEmpty: document.getElementById("sidebarGamesEmpty"),
  sidebarProfileButton: document.getElementById("sidebarProfileButton"),
  sidebarProfileName: document.getElementById("sidebarProfileName"),
  sidebarProfileHint: document.getElementById("sidebarProfileHint"),
  sidebarAvatar: document.getElementById("sidebarAvatar"),
  profileMenu: document.getElementById("profileMenu"),
  profileAccountButton: document.getElementById("profileAccountButton"),
  profileSettingsButton: document.getElementById("profileSettingsButton"),
  profileSignOutButton: document.getElementById("profileSignOutButton"),
  homeView: document.getElementById("homeView"),
  accountPage: document.getElementById("accountPage"),
  settingsPage: document.getElementById("settingsPage"),
  gameWorkspace: document.getElementById("gameWorkspace"),
  newGameModal: document.getElementById("newGameModal"),
  closeNewGameButton: document.getElementById("closeNewGameButton"),
  cancelNewGameButton: document.getElementById("cancelNewGameButton"),
  setupConventionSummary: document.getElementById("setupConventionSummary"),
  gameConventionButton: document.getElementById("gameConventionButton"),
  gameSeatsButton: document.getElementById("gameSeatsButton"),
  gameUndoButton: document.getElementById("gameUndoButton"),
  gameRedoButton: document.getElementById("gameRedoButton"),
  gameResetButton: document.getElementById("gameResetButton"),
  gameSaveButton: document.getElementById("gameSaveButton"),
  gameLoadInput: document.getElementById("gameLoadInput"),
  gameReportButton: document.getElementById("gameReportButton"),
  gameActionsButton: document.getElementById("gameActionsButton"),
  gameActionsMenu: document.getElementById("gameActionsMenu"),
  gameLoadLabel: document.getElementById("gameLoadLabel"),
  appHeader: document.querySelector(".app-header"),
  mobileMenuButton: document.getElementById("mobileMenuButton"),
  headerActions: document.getElementById("headerActions"),
  syncStatus: document.getElementById("syncStatus"),
  themeColorMeta: document.querySelector('meta[name="theme-color"]'),
  convention: document.getElementById("convention"),
  poolTarget: document.getElementById("poolTarget"),
  themeColor: document.getElementById("themeColor"),
  buttonTextColor: document.getElementById("buttonTextColor"),
  headerButtonColor: document.getElementById("headerButtonColor"),
  headerButtonTextColor: document.getElementById("headerButtonTextColor"),
  headerTextColor: document.getElementById("headerTextColor"),
  headerColor: document.getElementById("headerColor"),
  backgroundColor: document.getElementById("backgroundColor"),
  tableColor: document.getElementById("tableColor"),
  clothColor: document.getElementById("clothColor"),
  fieldTextColor: document.getElementById("fieldTextColor"),
  clothOpacity: document.getElementById("clothOpacity"),
  clothOpacityValue: document.getElementById("clothOpacityValue"),
  textBackdropColor: document.getElementById("textBackdropColor"),
  textBackdropOpacity: document.getElementById("textBackdropOpacity"),
  textBackdropOpacityValue: document.getElementById("textBackdropOpacityValue"),
  textBackdropShadow: document.getElementById("textBackdropShadow"),
  lineColor: document.getElementById("lineColor"),
  tableImageDropzone: document.getElementById("tableImageDropzone"),
  tableImageInput: document.getElementById("tableImageInput"),
  tableImagePreview: document.getElementById("tableImagePreview"),
  tableImagePreviewImg: document.getElementById("tableImagePreviewImg"),
  removeTableImageButton: document.getElementById("removeTableImageButton"),
  tableImageError: document.getElementById("tableImageError"),
  colorPalette: document.getElementById("mobileColorPalette"),
  paletteTargetLabel: document.getElementById("paletteTargetLabel"),
  paletteTargetSelect: document.getElementById("paletteTargetSelect"),
  paletteHexInput: document.getElementById("paletteHexInput"),
  paletteSwatches: document.getElementById("paletteSwatches"),
  paletteError: document.getElementById("paletteError"),
  closePaletteButton: document.getElementById("closePaletteButton"),
  lightModeButton: document.getElementById("lightModeButton"),
  darkModeButton: document.getElementById("darkModeButton"),
  scoreCountingMode: document.getElementById("scoreCountingMode"),
  poolClosingMode: document.getElementById("poolClosingMode"),
  playerCount: document.getElementById("playerCount"),
  playersSetup: document.getElementById("playersSetup"),
  startButton: document.getElementById("startButton"),
  gameType: document.getElementById("gameType"),
  declarer: document.getElementById("declarer"),
  declarerButtons: document.getElementById("declarerButtons"),
  declarerField: document.getElementById("declarerField"),
  contract: document.getElementById("contract"),
  contractButtons: document.getElementById("contractButtons"),
  contractField: document.getElementById("contractField"),
  roundRows: document.getElementById("roundRows"),
  roundStepTitle: document.getElementById("roundStepTitle"),
  roundRoleColumn: document.getElementById("roundRoleColumn"),
  roundTrickColumn: document.getElementById("roundTrickColumn"),
  misereCardsPanel: document.getElementById("misereCardsPanel"),
  misereCardsCounter: document.getElementById("misereCardsCounter"),
  misereReviewPanel: document.getElementById("misereReviewPanel"),
  misereReviewPlayers: document.getElementById("misereReviewPlayers"),
  misereReviewHint: document.getElementById("misereReviewHint"),
  misereReviewCards: document.getElementById("misereReviewCards"),
  manualPanel: document.getElementById("manualPanel"),
  manualPlayer: document.getElementById("manualPlayer"),
  manualArea: document.getElementById("manualArea"),
  manualTarget: document.getElementById("manualTarget"),
  manualAmount: document.getElementById("manualAmount"),
  manualNote: document.getElementById("manualNote"),
  addButton: document.getElementById("addButton"),
  recordValidationMessage: document.getElementById("recordValidationMessage"),
  resetButton: document.getElementById("resetButton"),
  message: document.getElementById("message"),
  gameCaption: document.getElementById("gameCaption"),
  statusTitle: document.getElementById("statusTitle"),
  conventionDescription: document.getElementById("conventionDescription"),
  gameConventionDescription: document.getElementById("gameConventionDescription"),
  conventionPanel: document.getElementById("conventionPanel"),
  conventionModalSelect: document.getElementById("conventionModalSelect"),
  conventionName: document.getElementById("conventionName"),
  conventionSettingInputs: [...document.querySelectorAll("[data-convention-setting]")],
  closedBadge: document.getElementById("closedBadge"),
  poolSheet: document.getElementById("poolSheet"),
  tableSettingsPreviewBadge: document.getElementById("tableSettingsPreviewBadge"),
  tableSettingsPreviewSheet: document.getElementById("tableSettingsPreviewSheet"),
  calculateScoresButton: document.getElementById("calculateScoresButton"),
  addPoolButton: document.getElementById("addPoolButton"),
  finishGameButton: document.getElementById("finishGameButton"),
  addPoolModal: document.getElementById("addPoolModal"),
  newPoolTarget: document.getElementById("newPoolTarget"),
  addPoolHint: document.getElementById("addPoolHint"),
  cancelAddPoolButton: document.getElementById("cancelAddPoolButton"),
  confirmAddPoolButton: document.getElementById("confirmAddPoolButton"),
  scoreBody: document.getElementById("scoreBody"),
  historyList: document.getElementById("historyList"),
  possibleGamesCard: document.getElementById("possibleGamesCard"),
  possibleGamesList: document.getElementById("possibleGamesList"),
  openRecordButton: document.getElementById("openRecordButton"),
  floatingRecordButton: document.getElementById("floatingRecordButton"),
  floatingShareButton: document.getElementById("floatingShareButton"),
  shareQrPopover: document.getElementById("shareQrPopover"),
  shareQrCode: document.getElementById("shareQrCode"),
  recordModal: document.getElementById("recordModal"),
  recordTitle: document.getElementById("recordTitle"),
  closeRecordButton: document.getElementById("closeRecordButton"),
  prevStepButton: document.getElementById("prevStepButton"),
  nextStepButton: document.getElementById("nextStepButton"),
  recordDetailsTitle: document.getElementById("recordDetailsTitle"),
  stepDot1: document.getElementById("stepDot1"),
  stepDot2: document.getElementById("stepDot2"),
  stepDot3: document.getElementById("stepDot3"),
  stepDot4: document.getElementById("stepDot4"),
  typeChoices: document.getElementById("typeChoices"),
  newGameButton: document.getElementById("newGameButton"),
  settingsButton: document.getElementById("settingsButton"),
  rulesButton: document.getElementById("rulesButton"),
  conventionButton: document.getElementById("conventionButton"),
  colorSettingsDrawer: document.getElementById("colorSettingsDrawer"),
  closeSettingsButton: document.getElementById("closeSettingsButton"),
  resetColorSettingsButton: document.getElementById("resetColorSettingsButton"),
  installAppFooter: document.getElementById("installAppFooter"),
  installAppButton: document.getElementById("installAppButton"),
  conventionModal: document.getElementById("conventionModal"),
  closeConventionButton: document.getElementById("closeConventionButton"),
  cancelConventionButton: document.getElementById("cancelConventionButton"),
  saveConventionButton: document.getElementById("saveConventionButton"),
  rulesModal: document.getElementById("rulesModal"),
  closeRulesButton: document.getElementById("closeRulesButton"),
  currentConventionRules: document.getElementById("currentConventionRules"),
  undoButton: document.getElementById("undoButton"),
  redoButton: document.getElementById("redoButton"),
  saveButton: document.getElementById("saveButton"),
  loadInput: document.getElementById("loadInput"),
  reportButton: document.getElementById("reportButton"),
  scoreConfirmModal: document.getElementById("scoreConfirmModal"),
  cancelScoreCalculationButton: document.getElementById("cancelScoreCalculationButton"),
  confirmScoreCalculationButton: document.getElementById("confirmScoreCalculationButton"),
  appConfirmModal: document.getElementById("appConfirmModal"),
  appConfirmPanel: document.querySelector("#appConfirmModal .app-confirm-panel"),
  appConfirmTitle: document.getElementById("appConfirmTitle"),
  appConfirmMessage: document.getElementById("appConfirmMessage"),
  cancelAppConfirmButton: document.getElementById("cancelAppConfirmButton"),
  confirmAppConfirmButton: document.getElementById("confirmAppConfirmButton"),
  renameGameModal: document.getElementById("renameGameModal"),
  renameGameForm: document.getElementById("renameGameForm"),
  renameGameInput: document.getElementById("renameGameInput"),
  cancelRenameGameButton: document.getElementById("cancelRenameGameButton"),
  accountButton: document.getElementById("accountButton"),
  accountModal: document.getElementById("accountModal"),
  accountTitle: document.getElementById("accountTitle"),
  closeAccountButton: document.getElementById("closeAccountButton"),
  accountLoading: document.getElementById("accountLoading"),
  retryAccountButton: document.getElementById("retryAccountButton"),
  accountGuestView: document.getElementById("accountGuestView"),
  accountIntro: document.getElementById("accountIntro"),
  accountVerificationView: document.getElementById("accountVerificationView"),
  accountUserView: document.getElementById("accountUserView"),
  googleSignInButton: document.getElementById("googleSignInButton"),
  emailAuthForm: document.getElementById("emailAuthForm"),
  accountEmail: document.getElementById("accountEmail"),
  accountPassword: document.getElementById("accountPassword"),
  accountPasswordField: document.getElementById("accountPasswordField"),
  accountDivider: document.querySelector("#accountGuestView .account-divider"),
  emailSignInButton: document.getElementById("emailSignInButton"),
  emailRegisterButton: document.getElementById("emailRegisterButton"),
  passwordResetButton: document.getElementById("passwordResetButton"),
  accountAvatar: document.getElementById("accountAvatar"),
  accountDisplayName: document.getElementById("accountDisplayName"),
  accountEmailLabel: document.getElementById("accountEmailLabel"),
  emailVerificationNotice: document.getElementById("emailVerificationNotice"),
  verificationEmail: document.getElementById("verificationEmail"),
  resendVerificationButton: document.getElementById("resendVerificationButton"),
  verificationSignOutButton: document.getElementById("verificationSignOutButton"),
  myGamesSection: document.getElementById("myGamesSection"),
  accountOverviewTab: document.getElementById("accountOverviewTab"),
  accountGamesTab: document.getElementById("accountGamesTab"),
  accountOverviewSection: document.getElementById("accountOverviewSection"),
  accountGamesSection: document.getElementById("accountGamesSection"),
  myGamesEmpty: document.getElementById("myGamesEmpty"),
  myGamesList: document.getElementById("myGamesList"),
  legacyImportSection: document.getElementById("legacyImportSection"),
  legacyGamesList: document.getElementById("legacyGamesList"),
  importLegacyGamesButton: document.getElementById("importLegacyGamesButton"),
  signOutButton: document.getElementById("signOutButton"),
  deleteAccountButton: document.getElementById("deleteAccountButton"),
  accountMessage: document.getElementById("accountMessage"),
};

// Application bootstrap and event wiring
async function initialize() {
  loadLocalProfileData();
  applyTheme();
  restoreTableImageFromStorage();
  registerServiceWorker();
  const urlGameId = getUrlGameId();
  shouldUnhideCurrentGame = Boolean(urlGameId);
  activeSharedGameId = urlGameId || null;
  if (activeSharedGameId) {
    storeLastSharedGameId(activeSharedGameId);
    setGameUrl(activeSharedGameId);
  }
  autosaveRestoreStatus = activeSharedGameId
    ? restoreAutosavedGame(activeSharedGameId)
    : prepareMainLanding();
  renderConventionOptions();
  syncControlsFromState();
  renderConventionPanel();
  renderSetupPlayers();
  bindEvents();
  installEmbeddedPages();
  hydrateSelectors();
  renderRoundRows();
  decorateInitialMisereCards();
  renderRulesCardExamples();
  refresh();
  showAppView(gameStarted() ? "game" : "home");
  renderSidebarGames();
  installUiBackGuard();
  await setupRemoteSync();
  if (urlGameId && autosaveRestoreStatus === "restored") subscribeRemoteGame(urlGameId);
  else if (urlGameId) loadRemoteGame(urlGameId);
  if (autosaveRestoreStatus === "failed") showMessage("Не удалось восстановить автосохранение.");
}

function bindEvents() {
  el.sidebarLogoButton?.addEventListener("click", () => {
    if (window.matchMedia("(max-width: 900px)").matches && document.body.classList.contains("sidebar-mobile-open")) {
      setMobileSidebarOpen(false);
      return;
    }
    toggleSidebarCollapsed();
  });
  el.mobileSidebarButton?.addEventListener("click", () => setMobileSidebarOpen(!document.body.classList.contains("sidebar-mobile-open")));
  el.sidebarBackdrop?.addEventListener("click", () => setMobileSidebarOpen(false));
  el.sidebarNewGameButton?.addEventListener("click", openNewGameSetup);
  el.homeNewGameButton?.addEventListener("click", openNewGameSetup);
  el.cancelNewGameButton?.addEventListener("click", cancelNewGameSetup);
  el.closeNewGameButton?.addEventListener("click", cancelNewGameSetup);
  el.newGameModal?.addEventListener("click", (event) => { if (event.target === el.newGameModal) cancelNewGameSetup(); });
  el.sidebarRulesButton?.addEventListener("click", () => { setMobileSidebarOpen(false); openRulesModal(); });
  el.sidebarSettingsButton?.addEventListener("click", openColorSettings);
  el.sidebarGamesList?.addEventListener("click", handleSidebarGameAction);
  el.gameActionsButton?.addEventListener("click", toggleGameActionsMenu);
  el.gameActionsMenu?.addEventListener("click", handleGameActionsMenuClick, true);
  el.sidebarProfileButton?.addEventListener("click", toggleProfileMenu);
  el.profileAccountButton?.addEventListener("click", (event) => { event.stopPropagation(); openAccountModal(); });
  el.profileSettingsButton?.addEventListener("click", (event) => { event.stopPropagation(); openColorSettings(); });
  el.profileSignOutButton?.addEventListener("click", (event) => { event.stopPropagation(); void signOutAccount(); });
  el.accountOverviewTab?.addEventListener("click", () => showAccountSection("overview"));
  el.accountGamesTab?.addEventListener("click", () => showAccountSection("games"));
  document.addEventListener("click", closeProfileMenuOnOutsideClick);
  document.addEventListener("click", closeGameMenusOnOutsideClick);
  el.mobileMenuButton?.addEventListener("click", toggleMobileMenu);
  el.headerActions?.addEventListener("click", (event) => {
    const action = event.target.closest("button, label");
    if (action) window.setTimeout(() => {
      if (!el.appConfirmModal.classList.contains("open")) closeMobileMenu();
    }, 0);
  });
  window.addEventListener("resize", () => {
    if (window.matchMedia("(min-width: 1501px)").matches) closeMobileMenu();
  });
  el.playerCount.addEventListener("change", updateSetupPlayerCount);
  el.convention.addEventListener("change", selectConvention);
  el.conventionModalSelect?.addEventListener("change", selectConventionFromModal);
  el.conventionName.addEventListener("input", updateCustomConventionName);
  el.conventionSettingInputs.forEach((input) => input.addEventListener("input", updateConventionSetting));
  el.themeColor.addEventListener("input", updateThemeFromInputs);
  el.buttonTextColor.addEventListener("input", updateThemeFromInputs);
  el.headerButtonColor.addEventListener("input", updateThemeFromInputs);
  el.headerButtonTextColor.addEventListener("input", updateThemeFromInputs);
  el.headerTextColor.addEventListener("input", updateThemeFromInputs);
  el.headerColor.addEventListener("input", updateThemeFromInputs);
  el.backgroundColor.addEventListener("input", updateThemeFromInputs);
  el.tableColor.addEventListener("input", updateThemeFromInputs);
  el.clothColor.addEventListener("input", updateThemeFromInputs);
  el.fieldTextColor.addEventListener("input", updateThemeFromInputs);
  el.clothOpacity?.addEventListener("input", updateClothOpacity);
  el.textBackdropColor.addEventListener("input", updateThemeFromInputs);
  el.textBackdropOpacity?.addEventListener("input", updateTextBackdropEffects);
  el.textBackdropShadow?.addEventListener("change", updateTextBackdropEffects);
  el.lineColor.addEventListener("input", updateThemeFromInputs);
  colorPaletteInputs().forEach((input) => input.addEventListener("change", updateThemeFromInputs));
  bindColorPaletteControls();
  el.resetColorSettingsButton?.addEventListener("click", resetColorSettings);
  bindTableImageControls();
  el.installAppButton?.addEventListener("click", installApp);
  window.addEventListener("beforeinstallprompt", handleBeforeInstallPrompt);
  window.addEventListener("appinstalled", handleAppInstalled);
  el.lightModeButton.addEventListener("click", () => setAppearanceMode("light"));
  el.darkModeButton.addEventListener("click", () => setAppearanceMode("dark"));
  el.poolClosingMode.addEventListener("change", () => {
    state.poolClosingMode = el.poolClosingMode.value === "total" ? "total" : "each";
    refresh();
    saveAutosavedGame();
  });
  el.startButton.addEventListener("click", startGame);
  el.calculateScoresButton.addEventListener("click", requestScoreCalculation);
  el.addPoolButton.addEventListener("click", openAddPoolModal);
  el.finishGameButton?.addEventListener("click", finishCurrentGame);
  el.cancelAddPoolButton.addEventListener("click", closeAddPoolModal);
  el.confirmAddPoolButton.addEventListener("click", addPoolTarget);
  el.addPoolModal.addEventListener("click", (event) => {
    if (event.target === el.addPoolModal) closeAddPoolModal();
  });
  el.cancelScoreCalculationButton.addEventListener("click", closeScoreConfirmation);
  el.confirmScoreCalculationButton.addEventListener("click", confirmScoreCalculation);
  el.scoreConfirmModal.addEventListener("click", (event) => {
    if (event.target === el.scoreConfirmModal) closeScoreConfirmation();
  });
  el.cancelAppConfirmButton.addEventListener("click", () => settleAppConfirmation(false));
  el.confirmAppConfirmButton.addEventListener("click", () => settleAppConfirmation(true));
  el.appConfirmModal.addEventListener("click", (event) => {
    if (event.target === el.appConfirmModal) settleAppConfirmation(false);
  });
  el.cancelRenameGameButton?.addEventListener("click", closeRenameGameDialog);
  el.renameGameModal?.addEventListener("click", (event) => {
    if (event.target === el.renameGameModal) closeRenameGameDialog();
  });
  el.renameGameForm?.addEventListener("submit", commitRenameGame);
  el.gameType.addEventListener("change", renderRoundRows);
  el.manualArea.addEventListener("change", updateManualTargetState);
  el.openRecordButton.addEventListener("click", openRecordWizard);
  el.floatingRecordButton.addEventListener("click", openRecordWizard);
  el.floatingShareButton?.addEventListener("click", shareCurrentGame);
  el.possibleGamesList?.addEventListener("click", selectPossibleGame);
  document.addEventListener("click", closeShareQrOnOutsideClick);
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") hideShareQrPopover();
  });
  el.closeRecordButton.addEventListener("click", closeRecordWizard);
  el.recordModal.addEventListener("click", (event) => {
    if (event.target === el.recordModal) closeRecordWizard();
  });
  el.prevStepButton.addEventListener("click", previousStep);
  el.nextStepButton.addEventListener("click", nextStep);
  el.typeChoices.addEventListener("click", selectType);
  el.declarerButtons.addEventListener("click", selectDeclarer);
  el.contractButtons.addEventListener("click", selectContract);
  el.misereCardsPanel.addEventListener("click", toggleMisereCard);
  el.misereReviewCards.addEventListener("click", toggleMisereReviewCard);
  el.addButton.addEventListener("click", addRecord);
  el.resetButton.addEventListener("click", resetScores);
  el.newGameButton.addEventListener("click", newGame);
  el.settingsButton.addEventListener("click", openColorSettings);
  el.closeSettingsButton.addEventListener("click", closeColorSettings);
  el.colorSettingsDrawer.addEventListener("click", (event) => {
    if (event.target === el.colorSettingsDrawer) closeColorSettings();
  });
  el.rulesButton.addEventListener("click", openRulesModal);
  el.conventionButton.addEventListener("click", openConventionModal);
  el.closeConventionButton.addEventListener("click", closeConventionModal);
  el.cancelConventionButton?.addEventListener("click", cancelConventionChanges);
  el.saveConventionButton?.addEventListener("click", saveConventionChanges);
  el.conventionModal.addEventListener("click", (event) => {
    if (event.target === el.conventionModal) closeConventionModal();
  });
  el.closeRulesButton.addEventListener("click", closeRulesModal);
  el.rulesModal.querySelector(".rules-nav")?.addEventListener("click", navigateRulesSection);
  el.rulesModal.addEventListener("click", (event) => {
    if (event.target === el.rulesModal) closeRulesModal();
  });
  document.addEventListener("keydown", (event) => {
    trapOpenOverlayFocus(event);
    if (event.key === "Escape") {
      closeTopOverlay();
    }
  });
  el.undoButton.addEventListener("click", undoRecord);
  el.redoButton.addEventListener("click", redoRecord);
  el.saveButton.addEventListener("click", saveGame);
  el.loadInput.addEventListener("change", loadGame);
  el.reportButton.addEventListener("click", copyReport);
  el.gameConventionButton?.addEventListener("click", openConventionModal);
  el.gameSeatsButton?.addEventListener("click", () => { closeGameActionsMenu(); openSeatChooser(); });
  el.gameUndoButton?.addEventListener("click", undoRecord);
  el.gameRedoButton?.addEventListener("click", redoRecord);
  el.gameResetButton?.addEventListener("click", resetScores);
  el.gameSaveButton?.addEventListener("click", saveGame);
  el.gameLoadInput?.addEventListener("change", async (event) => {
    await loadGame(event);
    closeGameActionsMenu();
  });
  el.gameReportButton?.addEventListener("click", copyReport);
  el.accountButton?.addEventListener("click", openAccountModal);
  el.closeAccountButton?.addEventListener("click", closeAccountModal);
  el.retryAccountButton?.addEventListener("click", retryAccountConnection);
  el.accountModal?.addEventListener("click", (event) => {
    if (event.target === el.accountModal) closeAccountModal();
  });
  el.googleSignInButton?.addEventListener("click", signInWithGoogleAccount);
  el.emailAuthForm?.addEventListener("submit", submitEmailAuth);
  el.emailRegisterButton?.addEventListener("click", toggleEmailAuthMode);
  el.passwordResetButton?.addEventListener("click", () => setAccountAuthMode("reset-password"));
  el.resendVerificationButton?.addEventListener("click", resendAccountVerification);
  el.verificationSignOutButton?.addEventListener("click", signOutAccount);
  el.myGamesList?.addEventListener("click", handleAccountGameAction);
  el.importLegacyGamesButton?.addEventListener("click", importSelectedLegacyGames);
  el.signOutButton?.addEventListener("click", signOutAccount);
  el.deleteAccountButton?.addEventListener("click", deleteAccount);
  window.addEventListener("focus", () => { if (isPendingEmailAccount(currentAuthUser)) void refreshAccountVerification({ silent: true }); });
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && isPendingEmailAccount(currentAuthUser)) void refreshAccountVerification({ silent: true });
  });
}

function installEmbeddedPages() {
  const accountPanel = el.accountModal?.querySelector(".account-panel");
  const settingsPanel = el.colorSettingsDrawer?.querySelector(".settings-drawer-panel");
  if (accountPanel && el.accountPage && accountPanel.parentElement !== el.accountPage) {
    accountPanel.removeAttribute("aria-modal");
    accountPanel.setAttribute("role", "region");
    el.accountPage.appendChild(accountPanel);
  }
  if (settingsPanel && el.settingsPage && settingsPanel.parentElement !== el.settingsPage) {
    settingsPanel.removeAttribute("aria-modal");
    settingsPanel.setAttribute("role", "region");
    el.settingsPage.appendChild(settingsPanel);
  }
  const collapsed = localStorage.getItem("preferans.ui.sidebar-collapsed.v1") === "1";
  document.body.classList.toggle("sidebar-collapsed", collapsed && window.matchMedia("(min-width: 901px)").matches);
  el.sidebarLogoButton?.setAttribute("aria-expanded", collapsed ? "false" : "true");
  el.sidebarLogoButton?.setAttribute("aria-label", collapsed ? "Развернуть меню" : "Свернуть меню");
}

function showAppView(view) {
  const requested = view === "game" && !gameStarted() ? "home" : view;
  const changed = activeAppView !== requested;
  activeAppView = requested;
  if (el.homeView) el.homeView.hidden = requested !== "home";
  if (el.accountPage) el.accountPage.hidden = requested !== "account";
  if (el.settingsPage) el.settingsPage.hidden = requested !== "settings";
  if (el.gameWorkspace) el.gameWorkspace.hidden = requested !== "game";
  if (changed) {
    setMobileSidebarOpen(false);
    closeProfileMenu();
    closeGameActionsMenu({ restoreFocus: false });
  }
}

function navigateAppView(view) {
  const requested = view === "game" && !gameStarted() ? "home" : view;
  if (requested === activeAppView) {
    setMobileSidebarOpen(false);
    closeProfileMenu();
    closeGameActionsMenu({ restoreFocus: false });
    showAppView(requested);
    return;
  }
  appViewHistory.push(activeAppView);
  showAppView(requested);
}

function returnFromAppPage() {
  const previous = appViewHistory.pop();
  showAppView(previous || (gameStarted() ? "game" : "home"));
}

function toggleSidebarCollapsed() {
  if (window.matchMedia("(max-width: 900px)").matches) {
    setMobileSidebarOpen(false);
    return;
  }
  const collapsed = !document.body.classList.contains("sidebar-collapsed");
  document.body.classList.toggle("sidebar-collapsed", collapsed);
  localStorage.setItem("preferans.ui.sidebar-collapsed.v1", collapsed ? "1" : "0");
  el.sidebarLogoButton?.setAttribute("aria-expanded", collapsed ? "false" : "true");
  el.sidebarLogoButton?.setAttribute("aria-label", collapsed ? "Развернуть меню" : "Свернуть меню");
}

function setMobileSidebarOpen(open) {
  document.body.classList.toggle("sidebar-mobile-open", Boolean(open));
  if (el.sidebarBackdrop) el.sidebarBackdrop.hidden = !open;
  el.mobileSidebarButton?.setAttribute("aria-expanded", open ? "true" : "false");
  el.mobileSidebarButton?.setAttribute("aria-label", open ? "Закрыть меню" : "Открыть меню");
}

function toggleProfileMenu(event) {
  event?.stopPropagation();
  if (!isDurableAccount(currentAuthUser)) {
    openAccountModal();
    return;
  }
  const open = Boolean(el.profileMenu?.hidden);
  if (el.profileMenu && open) {
    el.profileMenu.__home = el.profileMenu.parentElement;
    document.body.appendChild(el.profileMenu);
    positionOverlayMenu(el.profileMenu, el.sidebarProfileButton, { align: "start" });
  }
  if (el.profileMenu) el.profileMenu.hidden = !open;
  el.sidebarProfileButton?.setAttribute("aria-expanded", open ? "true" : "false");
}

function closeProfileMenu() {
  if (el.profileMenu) el.profileMenu.hidden = true;
  if (el.profileMenu?.__home?.isConnected) el.profileMenu.__home.appendChild(el.profileMenu);
  el.sidebarProfileButton?.setAttribute("aria-expanded", "false");
}

function positionOverlayMenu(menu, anchor, { align = "end" } = {}) {
  if (!menu || !anchor) return;
  const rect = anchor.getBoundingClientRect();
  menu.style.position = "fixed";
  menu.style.zIndex = "10020";
  menu.style.minWidth = `${Math.max(220, rect.width)}px`;
  menu.style.left = align === "start" ? `${Math.max(12, rect.left)}px` : "auto";
  menu.style.right = align === "end" ? `${Math.max(12, window.innerWidth - rect.right)}px` : "auto";
  menu.style.bottom = `${Math.max(12, window.innerHeight - rect.top + 8)}px`;
}

function closeProfileMenuOnOutsideClick(event) {
  if (!event.target.closest(".sidebar-profile-wrap")) closeProfileMenu();
}

function toggleGameActionsMenu(event) {
  event?.stopPropagation();
  if (!el.gameActionsMenu) return;
  const open = el.gameActionsMenu.hidden;
  closeSidebarGameMenus();
  el.gameActionsMenu.hidden = !open;
  el.gameActionsButton?.setAttribute("aria-expanded", open ? "true" : "false");
  if (open) requestAnimationFrame(() => el.gameActionsMenu.querySelector(":scope > button:not([disabled]), :scope > label:not(.is-disabled)")?.focus());
}

function closeGameActionsMenu({ restoreFocus = false } = {}) {
  if (!el.gameActionsMenu || el.gameActionsMenu.hidden) return false;
  el.gameActionsMenu.hidden = true;
  el.gameActionsButton?.setAttribute("aria-expanded", "false");
  if (restoreFocus && el.gameActionsButton?.isConnected) el.gameActionsButton.focus({ preventScroll: true });
  return true;
}

function handleGameActionsMenuClick(event) {
  const action = event.target.closest("button, label");
  if (!action || action.classList.contains("is-disabled") || action.disabled) return;
  closeGameActionsMenu({ restoreFocus: true });
}

function closeSidebarGameMenus() {
  const overlay = document.getElementById("sidebarGameOverlayMenu");
  const triggerId = overlay?.dataset.triggerId;
  overlay?.remove();
  el.sidebarGamesList?.querySelectorAll("[data-game-menu]").forEach((menu) => { menu.hidden = true; });
  el.sidebarGamesList?.querySelectorAll("[data-toggle-game-menu]").forEach((button) => button.setAttribute("aria-expanded", "false"));
  if (triggerId) document.getElementById(triggerId)?.setAttribute("aria-expanded", "false");
}

function closeGameMenusOnOutsideClick(event) {
  if (!event.target.closest(".table-actions")) closeGameActionsMenu();
  if (!event.target.closest(".sidebar-game-item")) closeSidebarGameMenus();
}

function renderSidebarGames() {
  if (!el.sidebarGamesList || !el.sidebarGamesEmpty) return;
  const registered = isDurableAccount(currentAuthUser);
  const current = currentAccountGameSummary();
  const games = registered
    ? accountGames
    : current ? [{ ...current, lastOpenedAt: Date.now(), hiddenAt: 0 }] : [];
  el.sidebarGamesEmpty.textContent = "У вас нет ни одной игры.";
  el.sidebarGamesEmpty.hidden = games.length > 0;
  el.sidebarGamesList.innerHTML = games.map((game) => {
    const active = game.gameId === state.gameId && gameStarted();
    const completed = game.lifecycleStatus === "completed";
    const title = gameTitleFromSummary(game);
    return `<li class="sidebar-game-item${active ? " is-active" : ""}" data-sidebar-game-item="${escapeHtml(game.gameId)}">
      <button class="sidebar-game-open" type="button" data-open-sidebar-game="${escapeHtml(game.gameId)}" title="${escapeHtml(title)}">
        <span class="sidebar-game-monogram" aria-hidden="true">${format(game.poolTarget)}</span><span class="sidebar-game-copy"><strong class="sidebar-game-title">${escapeHtml(title)}</strong><small>${escapeHtml(game.convention)} · Пуля до ${format(game.poolTarget)}</small>
        <span class="sidebar-game-status${completed ? " is-completed" : ""}">${game.players?.length || 0} игрока · ${completed ? "Завершена" : "В процессе"}</span></span>
      </button>
      <button class="sidebar-game-menu-button" type="button" data-toggle-game-menu="${escapeHtml(game.gameId)}" aria-label="Действия партии" aria-expanded="false"><span class="ui-icon" data-icon="menu" aria-hidden="true"></span></button>
      <div class="sidebar-game-menu" data-game-menu="${escapeHtml(game.gameId)}" hidden>
        <button type="button" data-rename-game="${escapeHtml(game.gameId)}"><span class="ui-icon" data-icon="edit" aria-hidden="true"></span><span>Переименовать</span></button>
        ${registered && !completed ? `<button type="button" data-edit-game-convention="${escapeHtml(game.gameId)}"><span class="ui-icon" data-icon="convention" aria-hidden="true"></span><span>Изменить конвенцию</span></button>` : ""}
        ${registered ? `<button type="button" data-hide-game="${escapeHtml(game.gameId)}"><span class="ui-icon" data-icon="hide" aria-hidden="true"></span><span>Скрыть</span></button>` : ""}
      </div>
    </li>`;
  }).join("");
}

async function handleSidebarGameAction(event) {
  const toggle = event.target.closest("[data-toggle-game-menu]");
  if (toggle) {
    event.stopPropagation();
    const previousOverlay = document.getElementById("sidebarGameOverlayMenu");
    if (previousOverlay) {
      const same = previousOverlay.dataset.gameId === toggle.dataset.toggleGameMenu;
      closeSidebarGameMenus();
      if (same) return;
    }
    const menu = el.sidebarGamesList.querySelector(`[data-game-menu="${CSS.escape(toggle.dataset.toggleGameMenu)}"]`);
    if (menu) {
      const overlay = menu.cloneNode(true);
      overlay.id = "sidebarGameOverlayMenu";
      overlay.hidden = false;
      overlay.dataset.gameId = toggle.dataset.toggleGameMenu;
      if (!toggle.id) toggle.id = `gameMenuTrigger-${toggle.dataset.toggleGameMenu}`;
      overlay.dataset.triggerId = toggle.id;
      overlay.addEventListener("click", handleSidebarGameAction);
      document.body.appendChild(overlay);
      const rect = toggle.getBoundingClientRect();
      overlay.style.position = "fixed";
      overlay.style.zIndex = "10020";
      overlay.style.left = `${Math.min(window.innerWidth - 236, Math.max(12, rect.right - 220))}px`;
      overlay.style.top = `${Math.min(window.innerHeight - 180, rect.bottom + 6)}px`;
      overlay.style.right = "auto";
    }
    toggle.setAttribute("aria-expanded", menu ? "true" : "false");
    return;
  }
  const hide = event.target.closest("[data-hide-game]");
  if (hide) {
    await hideAccountGame(hide.dataset.hideGame);
    return;
  }
  const rename = event.target.closest("[data-rename-game]");
  if (rename) {
    closeSidebarGameMenus();
    await renameSharedGame(rename.dataset.renameGame);
    return;
  }
  const edit = event.target.closest("[data-edit-game-convention]");
  const open = event.target.closest("[data-open-sidebar-game]");
  const gameId = normalizeGameId(edit?.dataset.editGameConvention || open?.dataset.openSidebarGame);
  if (!gameId) return;
  await switchToGame(gameId);
  if (edit && gameStarted() && state.lifecycleStatus !== "completed") openConventionModal();
}

function removeAccountGameOptimistically(gameId) {
  accountGames = accountGames.filter((game) => game.gameId !== gameId);
  renderSidebarGames();
  renderAccountGames();
}

function gameTitleFromSummary(game) {
  return String(game?.gameTitle || "").trim() || game?.players?.join(" · ") || game?.convention || "Партия";
}

async function renameSharedGame(value) {
  const gameId = normalizeGameId(value);
  if (!gameId) return;
  const summary = accountGames.find((game) => game.gameId === gameId);
  pendingRenameGameId = gameId;
  el.renameGameInput.value = gameTitleFromSummary(summary || (state.gameId === gameId ? state : null));
  setOverlayOpen(el.renameGameModal, true, el.renameGameInput);
}

function closeRenameGameDialog() {
  pendingRenameGameId = null;
  setOverlayOpen(el.renameGameModal, false);
}

async function commitRenameGame(event) {
  event.preventDefault();
  const gameId = normalizeGameId(pendingRenameGameId);
  const title = String(el.renameGameInput?.value || "").trim();
  if (!gameId || !title) return;
  closeRenameGameDialog();
  if (state.gameId !== gameId || !gameStarted()) await switchToGame(gameId);
  if (state.gameId !== gameId) return;
  if (title === gameTitleFromSummary(state)) return;
  state.gameTitle = title;
  state.remoteUpdatedAt = Date.now();
  upsertAccountGameOptimistically(currentAccountGameSummary());
  refresh();
  saveAutosavedGame({ type: "game-renamed", payload: { gameTitle: title } });
  await persistCurrentGameBeforeSwitch();
  await rememberCurrentGameNow({ unhide: true });
}

async function persistCurrentGameBeforeSwitch() {
  if (!gameStarted() || !state.gameId) return true;
  window.clearTimeout(remoteSaveTimer);
  remoteSaveTimer = null;
  try {
    await saveRemoteGame();
    await syncCoordinator?.flush();
    await localPersistenceQueue;
    const summary = currentAccountGameSummary();
    if (summary && userGameRepository && isDurableAccount(currentAuthUser)) {
      await userGameRepository.rememberGame(currentAuthUser, summary);
    }
    return true;
  } catch (error) {
    logger.warn("Game switch flush failed", { reason: error?.message, code: error?.code });
    showMessage(`${remoteSaveErrorMessage(error)} Переключение отменено.`);
    return false;
  }
}

async function switchToGame(gameId) {
  gameId = normalizeGameId(gameId);
  if (!gameId) return false;
  if (state.gameId === gameId && gameStarted()) {
    showAppView("game");
    return true;
  }
  if (!await persistCurrentGameBeforeSwitch()) return false;
  const previousState = cloneState();
  const previousGameId = normalizeGameId(state.gameId || activeSharedGameId);
  detachRemoteGame();
  const restored = restoreAutosavedGame(gameId);
  let loaded = restored === "restored";
  if (restored === "restored") {
    activeSharedGameId = gameId;
    state.gameId = gameId;
  } else {
    loaded = await loadRemoteGame(gameId);
  }
  if (!loaded || !gameStarted() || state.gameId !== gameId) {
    Object.assign(state, normalizeState(previousState));
    activeSharedGameId = previousGameId;
    if (previousGameId) {
      state.gameId = previousGameId;
      setGameUrl(previousGameId);
      subscribeRemoteGame(previousGameId);
      restoreState(state);
      showAppView("game");
    } else {
      clearGameUrl();
      showAppView("home");
    }
    renderSidebarGames();
    notify({
      type: "error",
      id: `game-open:${gameId}`,
      message: "Не удалось открыть партию. Она могла быть удалена, скрыта владельцем или временно недоступна.",
    });
    return false;
  }
  activeSharedGameId = gameId;
  shouldUnhideCurrentGame = true;
  storeLastSharedGameId(gameId);
  setGameUrl(gameId);
  subscribeRemoteGame(gameId);
  showAppView("game");
  if (userGameRepository && isDurableAccount(currentAuthUser)) await userGameRepository.unhideGame(currentAuthUser, gameId).catch(() => {});
  await refreshAccountGames();
  return true;
}

async function hideAccountGame(value) {
  const gameId = normalizeGameId(value);
  if (!gameId || !userGameRepository || !isDurableAccount(currentAuthUser)) return;
  const confirmed = await requestAppConfirmation({ title: "Скрыть партию?", message: "Партия исчезнет из «Моих игр», но останется доступна по общей ссылке.", confirmLabel: "Скрыть" });
  if (!confirmed) return;
  window.clearTimeout(rememberGameTimer);
  rememberGameTimer = null;
  shouldUnhideCurrentGame = false;
  if (state.gameId === gameId && gameStarted() && !await persistCurrentGameBeforeSwitch()) return;
  await userGameRepository.hideGame(currentAuthUser, gameId);
  removeAccountGameOptimistically(gameId);
  if (state.gameId === gameId) {
    detachRemoteGame();
    document.body.classList.remove("game-started", "game-completed");
    activeSharedGameId = null;
    clearGameUrl();
    showAppView("home");
  }
}

function renderSetupPlayers() {
  const count = Number(el.playerCount.value);
  const defaults = defaultPlayerNames(count);
  el.playersSetup.innerHTML = "";
  for (let i = 0; i < count; i += 1) {
    const label = document.createElement("label");
    label.innerHTML = `<span>${escapeHtml(defaults[i])}</span><input data-player-name="${i}" value="${escapeHtml(state.players[i] || defaults[i])}">`;
    el.playersSetup.appendChild(label);
  }
  el.playersSetup.querySelectorAll("[data-player-name]").forEach((input) => {
    input.addEventListener("input", updatePreviewPlayerNames);
  });
  renderConventionPanel();
}

function updatePreviewPlayerNames() {
  if (gameStarted()) return;
  state.players = [...document.querySelectorAll("[data-player-name]")]
    .map((input, index) => input.value.trim() || defaultPlayerNames(Number(el.playerCount.value))[index]);
  hydrateSelectors();
  renderRoundRows();
  refresh();
}

function updateSetupPlayerCount() {
  if (!gameStarted()) {
    resizePreviewPlayers(Number(el.playerCount.value));
  }
  renderSetupPlayers();
  hydrateSelectors();
  renderRoundRows();
  refresh();
}

function resizePreviewPlayers(count) {
  const defaults = defaultPlayerNames(count);
  const previousDefaults = defaultPlayerNames(state.players.length);
  const names = [...document.querySelectorAll("[data-player-name]")]
    .map((input, index) => input.value.trim() || state.players[index] || defaults[index]);
  state.players = Array.from({ length: count }, (_, index) => {
    const previous = names[index] || state.players[index];
    const wasDefault = !previous || previous === previousDefaults[index] || /^Игрок\s+\d+$/u.test(previous);
    return wasDefault ? defaults[index] : previous;
  });
  state.pool = state.players.map((_, index) => Number(state.pool[index] || 0));
  state.mountain = state.players.map((_, index) => Number(state.mountain[index] || 0));
  state.whists = state.players.map((_, i) => state.players.map((__, j) => Number((state.whists[i] || [])[j] || 0)));
  state.scoreLog = createScoreLog();
  state.lastChanged = null;
}

function standardConventionNames() {
  return Object.keys(STANDARD_CONVENTIONS);
}

function allConventions() {
  return [
    ...standardConventionNames().map((name) => cloneConvention(STANDARD_CONVENTIONS[name])),
    ...state.customConventions,
  ];
}

function cloneConvention(convention) {
  return JSON.parse(JSON.stringify(convention));
}

function saveAutosavedGame(command = null) {
  if (!gameStarted()) return;
  if (!applyingRemoteState) state.remoteUpdatedAt = Date.now();
  if (command) pendingRemoteCommand = command;
  let legacyWriteOk = true;
  try {
    const serialized = JSON.stringify({ started: true, state });
    if (activeSharedGameId) {
      localStorage.setItem(currentAutosaveKey(), serialized);
    } else {
      storePrimaryGameId(state.gameId);
      localStorage.setItem(AUTOSAVE_KEY, serialized);
      localStorage.setItem(PRIMARY_AUTOSAVE_BACKUP_KEY, serialized);
    }
  } catch (error) {
    // The legacy autosave is the primary source for restore on reload, so a failure here
    // (full or unavailable storage) must not stay silent — surface it after the versioned save.
    legacyWriteOk = false;
    lastLocalSaveError = error;
  }
  queueVersionedLocalSave(legacyWriteOk);
  queueRememberCurrentGame();
  if (!applyingRemoteState) queueRemoteSave();
}

let localSaveHealthy = true;
let lastLocalSaveError = null;

function reportLocalSaveFailure(error) {
  lastLocalSaveError = error || lastLocalSaveError;
  logger.warn("Local save failed", { reason: lastLocalSaveError?.message });
  if (!localSaveHealthy) return;
  localSaveHealthy = false;
  notify({
    type: "error",
    message: "Не удалось сохранить партию на этом устройстве: хранилище переполнено или недоступно. Сохраните игру в файл (меню партии → «Сохранить игру»), чтобы не потерять записи.",
    duration: 0,
    id: "local-save-failed",
  });
}

function markLocalSaveHealthy() {
  if (localSaveHealthy) return;
  localSaveHealthy = true;
  lastLocalSaveError = null;
  notify({ type: "success", message: "Сохранение на устройстве восстановлено.", duration: 6000, id: "local-save-failed" });
}

function queueVersionedLocalSave(legacyWriteOk = true) {
  const key = currentAutosaveKey();
  const snapshotState = cloneState();
  const revision = syncCoordinator?.currentSnapshot()?.revision || restoredSyncMetadata?.revision || 0;
  const pendingEvents = syncCoordinator?.pendingEvents?.() || restoredSyncMetadata?.pendingEvents || [];
  localPersistenceQueue = localPersistenceQueue.then(async () => {
    const snapshot = {
      schemaVersion: GAME_SCHEMA_VERSION,
      gameId: snapshotState.gameId,
      revision,
      state: snapshotState,
      stateHash: await hashValue(snapshotState),
      updatedAt: Date.now(),
      lifecycleStatus: snapshotState.lifecycleStatus === "completed" ? "completed" : "active",
      completedAt: snapshotState.lifecycleStatus === "completed" ? Number(snapshotState.completedAt || 0) || null : null,
    };
    const envelope = await createLocalEnvelope(snapshot, pendingEvents);
    localGameRepository.save(key, envelope);
    if (!activeSharedGameId) localStorage.setItem(PRIMARY_AUTOSAVE_BACKUP_KEY, JSON.stringify(envelope));
  }).then(
    () => { if (legacyWriteOk) markLocalSaveHealthy(); else reportLocalSaveFailure(lastLocalSaveError); },
    (error) => reportLocalSaveFailure(error),
  );
}

function clearAutosavedGame() {
  try {
    localGameRepository.remove(currentAutosaveKey());
    if (!activeSharedGameId) {
      localStorage.removeItem(PRIMARY_AUTOSAVE_BACKUP_KEY);
      storePrimaryGameId(null);
    }
  } catch (error) {
    // Ignore storage failures; this should never block the UI.
  }
}

function restoreAutosavedGame(expectedGameId = null) {
  try {
    const key = expectedGameId ? sharedAutosaveKey(expectedGameId) : AUTOSAVE_KEY;
    let raw = localStorage.getItem(key);
    let primaryGameId = storedPrimaryGameId();
    const primaryBackup = localStorage.getItem(PRIMARY_AUTOSAVE_BACKUP_KEY);
    const backupGameId = autosaveGameId(primaryBackup);
    const rawGameId = autosaveGameId(raw);
    const lastSharedGameId = storedLastSharedGameId();
    if (!expectedGameId && raw && rawGameId && rawGameId === lastSharedGameId) {
      localStorage.setItem(sharedAutosaveKey(rawGameId), raw);
      localStorage.removeItem(AUTOSAVE_KEY);
      if (backupGameId === rawGameId) localStorage.removeItem(PRIMARY_AUTOSAVE_BACKUP_KEY);
      raw = null;
      primaryGameId = primaryGameId === rawGameId ? null : primaryGameId;
      storePrimaryGameId(primaryGameId);
    }
    if (!expectedGameId && primaryGameId && raw && autosaveGameId(raw) !== primaryGameId) {
      const contaminatedGameId = autosaveGameId(raw);
      if (contaminatedGameId) localStorage.setItem(sharedAutosaveKey(contaminatedGameId), raw);
      localStorage.removeItem(AUTOSAVE_KEY);
      raw = null;
    }
    if (!expectedGameId && primaryGameId && !raw) {
      if (primaryBackup && backupGameId === primaryGameId) {
        raw = primaryBackup;
        localStorage.setItem(AUTOSAVE_KEY, primaryBackup);
      }
    }
    if (!raw && expectedGameId) {
      const legacyRaw = localStorage.getItem(AUTOSAVE_KEY);
      const legacy = legacyRaw ? JSON.parse(legacyRaw) : null;
      if (normalizeGameId(legacy?.state?.gameId) === expectedGameId) {
        raw = legacyRaw;
        localStorage.setItem(key, legacyRaw);
        if (primaryGameId !== expectedGameId) localStorage.removeItem(AUTOSAVE_KEY);
      }
    }
    if (!raw) return "";
    const parsed = JSON.parse(raw);
    if (!parsed?.started || !parsed.state) return "";
    restoredSyncMetadata = parsed.schemaVersion === GAME_SCHEMA_VERSION
      ? { revision: Number(parsed.revision || 0), stateHash: String(parsed.stateHash || ""), pendingEvents: Array.isArray(parsed.pendingEvents) ? parsed.pendingEvents : [] }
      : null;
    if (!expectedGameId && !storedPrimaryGameId()) {
      const legacyGameId = normalizeGameId(parsed.state.gameId);
      if (legacyGameId) {
        localStorage.setItem(sharedAutosaveKey(legacyGameId), raw);
        localStorage.removeItem(AUTOSAVE_KEY);
        return "";
      }
    }
    if (expectedGameId && normalizeGameId(parsed.state.gameId) !== expectedGameId) return "";
    Object.assign(state, normalizeState(parsed.state));
    ensureScoreLog();
    document.body.classList.add("game-started");
    document.body.classList.toggle("game-completed", state.lifecycleStatus === "completed");
    return "restored";
  } catch (error) {
    clearAutosavedGame();
    return "failed";
  }
}

function normalizeRemizWhistMode(source = {}, fallback = STANDARD_CONVENTIONS["Сочи"]) {
  if (["gentleman", "greedy"].includes(source.declarerRemizWhistMode)) return source.declarerRemizWhistMode;
  if (source.whistPreset === "greedy" || source.whistPreset === "responsible") return "greedy";
  if (source.whistPreset === "gentleman") return "gentleman";
  if (source.greedyWhist === "yes") return "greedy";
  if (source.greedyWhist === "no") return "gentleman";
  return fallback.declarerRemizWhistMode || "gentleman";
}

function normalizeWhistResponsibility(source = {}, fallback = STANDARD_CONVENTIONS["Сочи"]) {
  if (["half", "full"].includes(source.whistResponsibility)) return source.whistResponsibility;
  if (source.whistPreset === "responsible") return "full";
  if (source.whistPenaltyMultiplier != null && source.gamePenaltyMultiplier != null) {
    return Number(source.whistPenaltyMultiplier) >= Number(source.gamePenaltyMultiplier) ? "full" : "half";
  }
  return fallback.whistResponsibility || "half";
}

function normalizeWhistRequirementMode(source = {}, fallback = STANDARD_CONVENTIONS["Сочи"]) {
  if (["together", "each"].includes(source.whistRequirementMode)) return source.whistRequirementMode;
  if (source.whistPreset === "responsible") return "each";
  return fallback.whistRequirementMode || "together";
}

function currentConvention() {
  return allConventions().find((item) => item.name === state.convention) || cloneConvention(STANDARD_CONVENTIONS["Сочи"]);
}

function renderConventionOptions() {
  const selected = state.convention;
  const options = allConventions()
    .map((item) => `<option value="${escapeHtml(item.name)}">${escapeHtml(item.name)}</option>`)
    .join("");
  const value = allConventions().some((item) => item.name === selected) ? selected : "Сочи";
  if (el.convention) {
    el.convention.innerHTML = `${options}<option value="__custom__">Своя конвенция…</option>`;
    el.convention.value = value;
  }
  if (el.conventionModalSelect) {
    el.conventionModalSelect.innerHTML = options;
    el.conventionModalSelect.value = value;
    el.conventionModalSelect.disabled = false;
  }
  state.convention = value;
  updateSetupConventionSummary();
}

function prepareMainLanding() {
  try {
    const primary = localStorage.getItem(AUTOSAVE_KEY);
    const backup = localStorage.getItem(PRIMARY_AUTOSAVE_BACKUP_KEY);
    [[primary, autosaveGameId(primary)], [backup, autosaveGameId(backup)]].forEach(([raw, gameId]) => {
      if (!raw || !gameId) return;
      const key = sharedAutosaveKey(gameId);
      if (!localStorage.getItem(key)) localStorage.setItem(key, raw);
    });
    localStorage.removeItem(AUTOSAVE_KEY);
    localStorage.removeItem(PRIMARY_AUTOSAVE_BACKUP_KEY);
    storePrimaryGameId(null);
    return "";
  } catch (error) {
    return "failed";
  }
}

function autosaveGameId(raw) {
  try {
    return normalizeGameId(JSON.parse(raw || "null")?.state?.gameId);
  } catch (error) {
    return null;
  }
}

function sharedAutosaveKey(gameId) {
  return `${SHARED_AUTOSAVE_PREFIX}${normalizeGameId(gameId) || "unknown"}`;
}

function currentAutosaveKey() {
  return activeSharedGameId ? sharedAutosaveKey(activeSharedGameId) : AUTOSAVE_KEY;
}

function storedPrimaryGameId() {
  try {
    return normalizeGameId(localStorage.getItem(PRIMARY_GAME_ID_KEY));
  } catch (error) {
    return null;
  }
}

function storePrimaryGameId(gameId) {
  try {
    const normalized = normalizeGameId(gameId);
    if (normalized) localStorage.setItem(PRIMARY_GAME_ID_KEY, normalized);
    else localStorage.removeItem(PRIMARY_GAME_ID_KEY);
  } catch (error) {
    // Storage may be unavailable in private browsing; autosave already handles that case.
  }
}

function storedLastSharedGameId() {
  try {
    return normalizeGameId(localStorage.getItem(LAST_SHARED_GAME_ID_KEY));
  } catch (error) {
    return null;
  }
}

function storeLastSharedGameId(gameId) {
  try {
    const normalized = normalizeGameId(gameId);
    if (normalized) localStorage.setItem(LAST_SHARED_GAME_ID_KEY, normalized);
  } catch (error) {
    // Shared-link tracking is only a repair hint and must not block loading.
  }
}

function renderConventionPanel() {
  const convention = conventionDraft || currentConvention();
  const isCustom = !standardConventionNames().includes(convention.name);
  const title = document.getElementById("conventionSettingsTitle");
  if (title) title.textContent = "Настройки конвенции";
  if (el.conventionModalSelect) {
    el.conventionModalSelect.value = convention.name;
    el.conventionModalSelect.disabled = false;
  }
  if (el.conventionName) {
    el.conventionName.value = convention.name;
    el.conventionName.disabled = !isCustom;
  }
  el.conventionSettingInputs.forEach((input) => {
    if (input.type === "checkbox") input.checked = checkboxSettingChecked(input.dataset.conventionSetting, convention);
    else input.value = convention[input.dataset.conventionSetting] ?? "";
    input.disabled = false;
  });
  const raspassHelp = document.getElementById("raspassProgressionHelp");
  const exitHelp = document.getElementById("raspassExitProgressionHelp");
  if (raspassHelp) {
    raspassHelp.textContent = `${progressionNotation(convention.raspassProgression)}: стоимость очередного распаса. Обе последовательности переходят к следующей ступени после каждого распаса; часть в скобках повторяется.`;
  }
  if (exitHelp) {
    exitHelp.textContent = `${progressionNotation(convention.raspassExitProgression)}: минимальная игра для выхода на той же ступени; часть в скобках повторяется.`;
  }
  updateConventionDependencyStates(false);
  if (el.gameConventionDescription) el.gameConventionDescription.textContent = "";
  if (el.conventionDescription) el.conventionDescription.textContent = "";
}

function selectConvention() {
  if (el.convention.value === "__custom__") {
    el.convention.value = state.convention;
    openConventionModal({ createCustom: true });
    return;
  }
  state.convention = el.convention.value;
  renderConventionOptions();
  renderConventionPanel();
  refresh();
  updateSetupConventionSummary();
}

function selectConventionFromModal() {
  const selected = allConventions().find((item) => item.name === el.conventionModalSelect.value) || STANDARD_CONVENTIONS["Сочи"];
  conventionDraft = cloneConvention(selected);
  conventionDraftDirty = conventionEditSnapshot !== JSON.stringify(conventionDraft);
  renderConventionPanel();
}

function updateSetupConventionSummary() {
  if (!el.setupConventionSummary) return;
  const convention = currentConvention();
  const remiz = convention.declarerRemizWhistMode === "greedy" ? "жлобский ремиз" : "джентльменский ремиз";
  const raspass = convention.raspassScoringMode === "rostov-whist" ? "распасы — висты минимуму" : `распасы ${progressionNotation(convention.raspassProgression)} в гору`;
  const win = convention.gameWinWriteMode === "mountain-first" ? "игра сначала списывает гору" : "игра пишется в пулю";
  const zeroTricks = convention.raspassZeroTricksPoolPoints > 0
    ? `за 0 взяток +${format(convention.raspassZeroTricksPoolPoints)} в пулю`
    : "за 0 взяток записи нет";
  el.setupConventionSummary.textContent = `${win}; ${remiz}; ${raspass}; ${zeroTricks}; единица пули — ${format(convention.poolUnit)}.`;
}

function updateCustomConventionName() {
  if (!conventionDraft) return;
  const name = el.conventionName.value.trim();
  if (!name) return;
  conventionDraft.name = name;
  conventionDraftDirty = true;
}

function updateConventionSetting(event) {
  if (!conventionDraft) conventionDraft = cloneConvention(currentConvention());
  if (standardConventionNames().includes(conventionDraft.name)) conventionDraft.name = "Своя конвенция";
  const convention = conventionDraft;
  const key = event.target.dataset.conventionSetting;
  convention[key] = settingValue(event.target, convention[key]);
  if (key === "declarerRemizWhistMode") {
    convention.greedyWhist = convention.declarerRemizWhistMode === "greedy" ? "yes" : "no";
  }
  conventionDraftDirty = true;
  renderConventionPanel();
}

function updateConventionDependencyStates(locked) {
  const current = currentConvention();
  const exitDisabled = locked;
  const exitInput = document.querySelector('[data-convention-setting="raspassExitCondition"]');
  if (exitInput) exitInput.disabled = exitDisabled;

  ["restingTalonPool", "restingRaspassMountain"].forEach((key) => {
    const input = document.querySelector(`[data-convention-setting="${key}"]`);
    if (!input) return;
    const disabled = locked || state.players.length === 3 || (key === "restingRaspassMountain" && current.raspassTalonMode === "closed");
    input.disabled = disabled;
    input.closest("label")?.classList.toggle("disabled-field", disabled);
  });
}

function settingValue(input, fallback) {
  if (input.type === "checkbox") {
    if (yesNoConventionSettings().includes(input.dataset.conventionSetting)) return input.checked ? "yes" : "no";
    return input.checked;
  }
  if (input.tagName === "SELECT" || input.tagName === "TEXTAREA") return input.value;
  if (input.dataset.conventionSetting === "raspassZeroTricksPoolPoints") {
    return clampNumber(Math.trunc(Number(input.value)), 0, 100, fallback);
  }
  return clampNumber(input.value, Number(input.min || 0), Number(input.max || 1000), fallback);
}

function yesNoConventionSettings() {
  return ["restingTalonPool", "restingRaspassMountain"];
}

function checkboxSettingChecked(key, convention) {
  const value = convention[key];
  if (yesNoConventionSettings().includes(key)) return value === "yes" || value === true;
  return Boolean(value);
}

function ensureCustomConvention() {
  const current = currentConvention();
  if (!standardConventionNames().includes(current.name)) return current;
  const custom = cloneConvention(current);
  custom.name = uniqueConventionName("Своя конвенция");
  state.customConventions.push(custom);
  state.convention = custom.name;
  return custom;
}

function uniqueConventionName(base, currentItem) {
  const cleanBase = base.trim() || "Своя конвенция";
  const existing = allConventions()
    .filter((item) => item !== currentItem)
    .map((item) => item.name);
  if (!existing.includes(cleanBase)) return cleanBase;
  let index = 2;
  while (existing.includes(`${cleanBase} ${index}`)) index += 1;
  return `${cleanBase} ${index}`;
}

function normalizeConventionConfig(source) {
  const fallback = STANDARD_CONVENTIONS["Сочи"];
  const whistRequirementMode = normalizeWhistRequirementMode(source, fallback);
  const declarerRemizWhistMode = normalizeRemizWhistMode(source, fallback);
  const whistResponsibility = normalizeWhistResponsibility(source, fallback);
  return {
    name: String(source.name || "Своя конвенция"),
    game6: Number(source.game6 ?? fallback.game6),
    game7: Number(source.game7 ?? fallback.game7),
    game8: Number(source.game8 ?? fallback.game8),
    game9: Number(source.game9 ?? fallback.game9),
    game10: Number(source.game10 ?? fallback.game10),
    gamePenaltyMultiplier: Number(source.gamePenaltyMultiplier ?? fallback.gamePenaltyMultiplier),
    whistTrickMultiplier: Number(source.whistTrickMultiplier ?? fallback.whistTrickMultiplier),
    whistPenaltyMultiplier: Number(source.whistPenaltyMultiplier ?? fallback.whistPenaltyMultiplier),
    declarerRemizWhistMode,
    whistResponsibility,
    raspassProgression: normalizeProgression(
      source.raspassProgression ?? fallback.raspassProgression,
      source.raspassProgressionStop
    ),
    raspassExitProgression: normalizeExitProgression(source, fallback),
    raspassExitCondition: source.raspassExitCondition || fallback.raspassExitCondition,
    raspassZeroTricksPoolPoints: normalizeRaspassZeroTricksPoolPoints(source, fallback),
    raspassScoringMode: normalizeRaspassScoringMode(source.raspassScoringMode, fallback.raspassScoringMode),
    gameWinWriteMode: normalizeGameWinWriteMode(source.gameWinWriteMode, fallback.gameWinWriteMode),
    raspassTalonMode: normalizeRaspassTalonMode(source.raspassTalonMode, fallback.raspassTalonMode),
    underThreeLoss: Boolean(source.underThreeLoss ?? fallback.underThreeLoss),
    misereExitsRaspass: Boolean(source.misereExitsRaspass ?? fallback.misereExitsRaspass),
    greedyWhist: declarerRemizWhistMode === "greedy" ? "yes" : "no",
    restingTalonPool: normalizeYesNoSetting(source.restingTalonPool, fallback.restingTalonPool),
    restingRaspassMountain: normalizeYesNoSetting(source.restingRaspassMountain, fallback.restingRaspassMountain),
    whistShortfallDistribution: source.whistShortfallDistribution || fallback.whistShortfallDistribution,
    whistRequirementMode,
    minWhist6: Number(source.minWhist6 ?? source.minWhistTricks ?? fallback.minWhist6),
    minWhist7: Number(source.minWhist7 ?? source.minWhistTricks ?? fallback.minWhist7),
    minWhist8: Number(source.minWhist8 ?? source.minWhistTricks ?? fallback.minWhist8),
    minWhist9: Number(source.minWhist9 ?? fallback.minWhist9 ?? 1),
    minWhist10: Number(source.minWhist10 ?? fallback.minWhist10 ?? 0),
    poolUnit: Number(source.poolUnit ?? fallback.poolUnit),
    mountainUnit: Number(source.mountainUnit ?? source.poolUnit ?? fallback.mountainUnit ?? fallback.poolUnit),
    notes: source.notes || "",
  };
}

function normalizeYesNoSetting(value, fallback) {
  if (value === true || value === "yes") return "yes";
  if (value === false || value === "no") return "no";
  return fallback;
}

function normalizeRaspassScoringMode(value, fallback = "mountain") {
  return ["mountain", "rostov-whist"].includes(value) ? value : fallback || "mountain";
}

function normalizeGameWinWriteMode(value, fallback = "pool") {
  return ["pool", "mountain-first"].includes(value) ? value : fallback || "pool";
}

function normalizeRaspassTalonMode(value, fallback = "standard") {
  return ["standard", "closed"].includes(value) ? value : fallback || "standard";
}

function normalizeProgression(value, legacyStop = "") {
  if (value === "linear" || value === "double") value = "6-7-8";
  if (value === "none") return "6";
  if (value === "6-7-8" && legacyStop === "cycle") return "cycle-6-7-8";
  const allowed = ["6", "7", "6-7", "6-7-8", "cycle-6-7-8", "6-7-7-8", "6-7-8-9"];
  return allowed.includes(value) ? value : "6";
}

function normalizeExitProgression(source, fallback) {
  if (source.raspassExitProgression != null) return normalizeProgression(source.raspassExitProgression);
  if (fallback.raspassExitProgression != null && source.raspassProgression == null) {
    return normalizeProgression(fallback.raspassExitProgression);
  }
  return normalizeProgression(source.raspassProgression ?? fallback.raspassProgression, source.raspassProgressionStop);
}

function normalizeRaspassZeroTricksPoolPoints(source, fallback) {
  const explicit = source?.raspassZeroTricksPoolPoints;
  if (explicit !== undefined && explicit !== null && explicit !== "") {
    return clampNumber(Math.trunc(Number(explicit)), 0, 100, 0);
  }
  const legacy = source?.raspassZeroTricksPool;
  if (legacy !== undefined && legacy !== null) {
    if (typeof legacy === "string") return legacy === "true" || Number(legacy) > 0 ? 1 : 0;
    return legacy === true || Number(legacy) > 0 ? 1 : 0;
  }
  const fallbackValue = fallback?.raspassZeroTricksPoolPoints ?? fallback?.raspassZeroTricksPool ?? 0;
  if (typeof fallbackValue === "boolean") return fallbackValue ? 1 : 0;
  return clampNumber(Math.trunc(Number(fallbackValue)), 0, 100, 0);
}

function defaultThemeColor(mode = state.appearanceMode) {
  return mode === "dark" ? "#ffffff" : "#2b313a";
}

function defaultButtonTextColor(mode = state.appearanceMode) {
  return mode === "dark" ? "#23282f" : "#ffffff";
}

function defaultHeaderButtonColor(mode = state.appearanceMode) {
  return defaultThemeColor(mode);
}

function defaultHeaderButtonTextColor(mode = state.appearanceMode) {
  return defaultButtonTextColor(mode);
}

function defaultHeaderTextColor(mode = state.appearanceMode) {
  return mode === "dark" ? "#ffffff" : "#23282f";
}

function defaultHeaderColor(mode = state.appearanceMode) {
  return mode === "dark" ? "#23282f" : "#ffffff";
}

function defaultBackgroundColor(mode = state.appearanceMode) {
  return mode === "dark" ? "#252a31" : "#ffffff";
}

function defaultTableColor(mode = state.appearanceMode) {
  return mode === "dark" ? "#2b313a" : "#ffffff";
}

function defaultSheetColor(mode = state.appearanceMode) {
  return mode === "dark" ? "#20252c" : "#ffffff";
}

function defaultTextBackdropColor(mode = state.appearanceMode) {
  return defaultSheetColor(mode);
}

function defaultFieldTextColor(mode = state.appearanceMode) {
  return mode === "dark" ? "#edf3f8" : "#18202a";
}

function defaultLineColor(mode = state.appearanceMode) {
  return mode === "dark" ? "#F5F5F5" : "#3f454a";
}

function defaultThemeColors(mode = state.appearanceMode) {
  return {
    themeColor: defaultThemeColor(mode),
    buttonTextColor: defaultButtonTextColor(mode),
    headerButtonColor: defaultHeaderButtonColor(mode),
    headerButtonTextColor: defaultHeaderButtonTextColor(mode),
    headerTextColor: defaultHeaderTextColor(mode),
    headerColor: defaultHeaderColor(mode),
    backgroundColor: defaultBackgroundColor(mode),
    tableColor: defaultTableColor(mode),
    clothColor: defaultSheetColor(mode),
    fieldTextColor: defaultFieldTextColor(mode),
    textBackdropColor: defaultTextBackdropColor(mode),
    lineColor: defaultLineColor(mode),
  };
}

function colorsMatchDefaults(mode = state.appearanceMode) {
  const defaults = defaultThemeColors(mode);
  const colorsDefault = Object.entries(defaults).every(([key, value]) => (state[key] || value).toLowerCase() === value.toLowerCase());
  const clothOpacityDefault = normalizeClothOpacity(state.clothOpacity) === DEFAULT_CLOTH_OPACITY;
  const backdropEffectsDefault = normalizeTextBackdropOpacity(state.textBackdropOpacity) === DEFAULT_TEXT_BACKDROP_OPACITY
    && state.textBackdropShadow !== true;
  return colorsDefault && clothOpacityDefault && backdropEffectsDefault && !tableImageLoaded;
}

function syncColorResetButton() {
  if (!el.resetColorSettingsButton) return;
  el.resetColorSettingsButton.disabled = colorsMatchDefaults();
}

async function resetColorSettings() {
  Object.assign(state, defaultThemeColors());
  state.clothOpacity = DEFAULT_CLOTH_OPACITY;
  state.textBackdropOpacity = DEFAULT_TEXT_BACKDROP_OPACITY;
  state.textBackdropShadow = DEFAULT_TEXT_BACKDROP_SHADOW;
  await clearTableImage();
  applyTheme();
  saveAutosavedGame({ type: "settings-changed", payload: { area: "appearance-reset" } });
  queueProfilePreferencesSave();
}
function bindTableImageControls() {
  if (!el.tableImageDropzone || !el.tableImageInput) return;
  el.tableImageDropzone.addEventListener("click", () => el.tableImageInput.click());
  el.tableImageInput.addEventListener("change", () => handleTableImageFiles(el.tableImageInput.files));
  ["dragenter", "dragover"].forEach((eventName) => {
    el.tableImageDropzone.addEventListener(eventName, (event) => {
      event.preventDefault();
      el.tableImageDropzone.classList.add("drag-over");
    });
  });
  ["dragleave", "drop"].forEach((eventName) => {
    el.tableImageDropzone.addEventListener(eventName, (event) => {
      event.preventDefault();
      el.tableImageDropzone.classList.remove("drag-over");
    });
  });
  el.tableImageDropzone.addEventListener("drop", (event) => handleTableImageFiles(event.dataTransfer?.files));
  el.removeTableImageButton?.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    clearTableImage();
  });
  el.removeTableImageButton?.addEventListener("keydown", (event) => {
    if (event.key !== "Enter" && event.key !== " ") return;
    event.preventDefault();
    event.stopPropagation();
    clearTableImage();
  });
}

async function handleTableImageFiles(fileList) {
  const file = fileList?.[0];
  if (!file) return;
  clearTableImageError();
  if (!TABLE_IMAGE_TYPES.has(file.type)) {
    showTableImageError("\u041f\u043e\u0434\u0434\u0435\u0440\u0436\u0438\u0432\u0430\u044e\u0442\u0441\u044f \u0442\u043e\u043b\u044c\u043a\u043e PNG \u0438 JPEG.");
    resetTableImageInput();
    return;
  }
  if (file.size > TABLE_IMAGE_MAX_BYTES) {
    showTableImageError("\u041a\u0430\u0440\u0442\u0438\u043d\u043a\u0430 \u0431\u043e\u043b\u044c\u0448\u0435 20 \u041c\u0411. \u0412\u044b\u0431\u0435\u0440\u0438\u0442\u0435 \u0444\u0430\u0439\u043b \u043f\u043e\u043c\u0435\u043d\u044c\u0448\u0435.");
    resetTableImageInput();
    return;
  }
  try {
    await saveTableImageToStorage(file);
    setTableImageBlob(file);
    clearTableImageError();
    resetTableImageInput();
  } catch (error) {
    console.warn("Table image save failed", error);
    showTableImageError("\u041d\u0435 \u0443\u0434\u0430\u043b\u043e\u0441\u044c \u0441\u043e\u0445\u0440\u0430\u043d\u0438\u0442\u044c \u043a\u0430\u0440\u0442\u0438\u043d\u043a\u0443 \u0432 \u0431\u0440\u0430\u0443\u0437\u0435\u0440\u0435.");
  }
}

function setTableImageBlob(blob) {
  if (tableImageObjectUrl) URL.revokeObjectURL(tableImageObjectUrl);
  tableImageObjectUrl = URL.createObjectURL(blob);
  tableImageLoaded = true;
  renderTableImagePreview();
  applyTheme();
}

function renderTableImagePreview() {
  if (!el.tableImageDropzone || !el.tableImagePreview || !el.tableImagePreviewImg) return;
  el.tableImageDropzone.classList.toggle("has-image", tableImageLoaded);
  el.tableImagePreview.hidden = !tableImageLoaded;
  if (tableImageLoaded) el.tableImagePreviewImg.src = tableImageObjectUrl;
  else el.tableImagePreviewImg.removeAttribute("src");
  syncColorResetButton();
  if (activePaletteInput) syncColorPalette(activePaletteInput);
  applySheetLineColorToSvg();
  applySheetLineColorToSvg(el.tableSettingsPreviewSheet);
}

async function restoreTableImageFromStorage() {
  try {
    const stored = await readTableImageFromStorage();
    if (stored?.blob) setTableImageBlob(stored.blob);
    else renderTableImagePreview();
  } catch (error) {
    console.warn("Table image restore failed", error);
    renderTableImagePreview();
  }
}

async function clearTableImage() {
  try {
    await deleteTableImageFromStorage();
  } catch (error) {
    console.warn("Table image delete failed", error);
  }
  if (tableImageObjectUrl) URL.revokeObjectURL(tableImageObjectUrl);
  tableImageObjectUrl = "";
  tableImageLoaded = false;
  renderTableImagePreview();
  clearTableImageError();
  resetTableImageInput();
  applyTheme();
}

function showTableImageError(message) {
  if (el.tableImageError) el.tableImageError.textContent = message;
}

function clearTableImageError() {
  if (el.tableImageError) el.tableImageError.textContent = "";
}

function resetTableImageInput() {
  if (el.tableImageInput) el.tableImageInput.value = "";
}

function openTableImageDb() {
  return new Promise((resolve, reject) => {
    if (!window.indexedDB) {
      reject(new Error("IndexedDB unavailable"));
      return;
    }
    const request = indexedDB.open(TABLE_IMAGE_DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(TABLE_IMAGE_STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function withTableImageStore(mode, action) {
  const db = await openTableImageDb();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction(TABLE_IMAGE_STORE, mode);
    const store = transaction.objectStore(TABLE_IMAGE_STORE);
    const request = action(store);
    transaction.oncomplete = () => {
      db.close();
      resolve(request?.result);
    };
    transaction.onerror = () => {
      db.close();
      reject(transaction.error);
    };
  });
}

function saveTableImageToStorage(file) {
  return withTableImageStore("readwrite", (store) => store.put({
    blob: file,
    name: file.name,
    type: file.type,
    size: file.size,
    updatedAt: Date.now(),
  }, TABLE_IMAGE_KEY));
}

function readTableImageFromStorage() {
  return withTableImageStore("readonly", (store) => store.get(TABLE_IMAGE_KEY));
}

function deleteTableImageFromStorage() {
  return withTableImageStore("readwrite", (store) => store.delete(TABLE_IMAGE_KEY));
}

function setAppearanceMode(mode) {
  const nextMode = mode === "dark" ? "dark" : "light";
  if (state.appearanceMode === nextMode) return;
  const previousDefaults = defaultThemeColors(state.appearanceMode);
  const nextDefaults = defaultThemeColors(nextMode);
  const defaultKeys = Object.keys(previousDefaults).filter((key) => {
    const current = String(state[key] || "").toLowerCase();
    return !current || current === String(previousDefaults[key]).toLowerCase();
  });
  state.appearanceMode = nextMode;
  defaultKeys.forEach((key) => {
    state[key] = nextDefaults[key];
  });
  applyTheme();
  saveAutosavedGame();
}

function syncAppearanceModeControls() {
  const dark = state.appearanceMode === "dark";
  if (el.lightModeButton) {
    el.lightModeButton.classList.toggle("active", !dark);
    el.lightModeButton.setAttribute("aria-pressed", String(!dark));
  }
  if (el.darkModeButton) {
    el.darkModeButton.classList.toggle("active", dark);
    el.darkModeButton.setAttribute("aria-pressed", String(dark));
  }
}

function updateThemeFromInputs() {
  state.themeColor = el.themeColor.value || defaultThemeColor();
  state.buttonTextColor = el.buttonTextColor.value || defaultButtonTextColor();
  state.headerButtonColor = el.headerButtonColor.value || defaultHeaderButtonColor();
  state.headerButtonTextColor = el.headerButtonTextColor.value || defaultHeaderButtonTextColor();
  state.headerTextColor = el.headerTextColor.value || defaultHeaderTextColor();
  state.headerColor = el.headerColor.value || defaultHeaderColor();
  state.backgroundColor = el.backgroundColor.value || defaultBackgroundColor();
  state.tableColor = el.tableColor.value || defaultTableColor();
  state.clothColor = el.clothColor.value || defaultSheetColor();
  state.fieldTextColor = el.fieldTextColor.value || defaultFieldTextColor();
  state.clothOpacity = normalizeClothOpacity(el.clothOpacity?.value);
  state.textBackdropColor = el.textBackdropColor.value || defaultTextBackdropColor();
  state.lineColor = el.lineColor.value || defaultLineColor();
  applyTheme();
  saveAutosavedGame();
}

function normalizeTextBackdropOpacity(value) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return DEFAULT_TEXT_BACKDROP_OPACITY;
  return Math.min(100, Math.max(0, Math.round(numeric)));
}

function normalizeClothOpacity(value) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return DEFAULT_CLOTH_OPACITY;
  return Math.min(100, Math.max(0, Math.round(numeric)));
}

function syncClothOpacityControl() {
  state.clothOpacity = normalizeClothOpacity(state.clothOpacity);
  if (el.clothOpacity) {
    el.clothOpacity.value = String(state.clothOpacity);
    syncRangeProgress(el.clothOpacity, state.clothOpacity);
  }
  if (el.clothOpacityValue) el.clothOpacityValue.value = `${state.clothOpacity}%`;
}

function updateClothOpacity() {
  state.clothOpacity = normalizeClothOpacity(el.clothOpacity?.value);
  applyTheme();
  saveAutosavedGame();
  queueProfilePreferencesSave();
}

function syncTextBackdropEffectsControls() {
  state.textBackdropOpacity = normalizeTextBackdropOpacity(state.textBackdropOpacity);
  state.textBackdropShadow = state.textBackdropShadow === true;
  if (el.textBackdropOpacity) {
    el.textBackdropOpacity.value = String(state.textBackdropOpacity);
    syncRangeProgress(el.textBackdropOpacity, state.textBackdropOpacity);
  }
  if (el.textBackdropOpacityValue) el.textBackdropOpacityValue.value = `${state.textBackdropOpacity}%`;
  if (el.textBackdropShadow) el.textBackdropShadow.checked = state.textBackdropShadow;
}

function syncRangeProgress(input, value) {
  if (!input) return;
  const min = Number(input.min) || 0;
  const max = Number(input.max) || 100;
  const numeric = Math.min(max, Math.max(min, Number(value) || 0));
  const progress = max === min ? 0 : ((numeric - min) / (max - min)) * 100;
  input.style.setProperty("--range-progress", `${progress}%`);
}

function updateTextBackdropEffects() {
  state.textBackdropOpacity = normalizeTextBackdropOpacity(el.textBackdropOpacity?.value);
  state.textBackdropShadow = el.textBackdropShadow?.checked === true;
  applyTheme();
  saveAutosavedGame();
  queueProfilePreferencesSave();
}

function bindColorPaletteControls() {
  if (!el.colorPalette || !el.paletteSwatches) return;
  el.colorPalette.hidden = true;
  if (!el.paletteSwatches.dataset.ready) {
    COLOR_PALETTE.forEach((color) => {
      const button = document.createElement("button");
      button.type = "button";
      button.className = "palette-swatch";
      button.style.setProperty("--swatch", color);
      button.dataset.color = color;
      button.setAttribute("aria-label", color);
      button.addEventListener("click", () => applyPaletteColor(color));
      el.paletteSwatches.appendChild(button);
    });
    el.paletteSwatches.dataset.ready = "true";
  }

  colorPaletteInputs().forEach((input) => {
    const field = input.closest(".color-field");
    const requestPalette = (event) => {
      if (!isMobileColorPaletteTarget(input)) return;
      event.preventDefault();
      event.stopPropagation();
      input.blur();
      openColorPalette(input);
    };
    field?.addEventListener("click", requestPalette);
    input.addEventListener("pointerdown", requestPalette);
    input.addEventListener("click", requestPalette);
    input.addEventListener("focus", () => {
      if (isMobileColorPaletteTarget(input)) openColorPalette(input);
    });
    input.addEventListener("input", () => {
      if (activePaletteInput === input && !el.colorPalette.hidden) syncColorPalette(input);
    });
  });

  el.colorPalette.addEventListener("click", (event) => {
    if (event.target === el.colorPalette) closeColorPalette();
  });
  el.closePaletteButton?.addEventListener("click", closeColorPalette);
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") closeColorPalette();
  });
  window.addEventListener("resize", () => {
    if (!isMobileColorPaletteTarget(activePaletteInput)) closeColorPalette();
  });
  el.paletteHexInput?.addEventListener("input", () => {
    const normalized = normalizeHexInput(el.paletteHexInput.value);
    if (!normalized) {
      setPaletteError(el.paletteHexInput.value.trim() ? "Введите цвет в формате #RRGGBB." : "");
      return;
    }
    applyPaletteColor(normalized, { keepFocus: true });
  });
}

function colorPaletteInputs() {
  return THEME_COLOR_INPUT_IDS.map((id) => el[id]).filter(Boolean);
}

function isMobileColorPaletteTarget(input) {
  return Boolean(input && colorPaletteInputs().includes(input) && window.matchMedia("(max-width: 720px)").matches);
}

function closeColorPalette() {
  if (el.colorPalette) el.colorPalette.hidden = true;
  activePaletteInput = null;
  setPaletteError("");
}

function openColorPalette(input) {
  if (!input || !el.colorPalette || !isMobileColorPaletteTarget(input)) {
    closeColorPalette();
    return;
  }
  activePaletteInput = input;
  el.colorPalette.hidden = false;
  syncColorPalette(input);
}
function syncColorPalette(input = activePaletteInput) {
  if (!input || !el.colorPalette) return;
  activePaletteInput = input;
  const value = normalizeHexInput(input.value) || "#000000";
  const label = input.closest(".color-field")?.querySelector("span")?.textContent?.trim() || "Цвет";
  if (el.paletteTargetLabel) el.paletteTargetLabel.textContent = label;
  if (el.paletteTargetSelect && el.paletteTargetSelect.value !== input.id) el.paletteTargetSelect.value = input.id;
  if (el.paletteHexInput && document.activeElement !== el.paletteHexInput) el.paletteHexInput.value = value;
  el.paletteSwatches?.querySelectorAll(".palette-swatch").forEach((swatch) => {
    const selected = swatch.dataset.color?.toLowerCase() === value.toLowerCase();
    swatch.classList.toggle("selected", selected);
    swatch.setAttribute("aria-pressed", String(selected));
  });
  setPaletteError("");
}

function applyPaletteColor(color, options = {}) {
  const normalized = normalizeHexInput(color);
  if (!normalized || !activePaletteInput) return;
  activePaletteInput.value = normalized;
  activePaletteInput.dispatchEvent(new Event("input", { bubbles: true }));
  activePaletteInput.dispatchEvent(new Event("change", { bubbles: true }));
  if (el.paletteHexInput && !options.keepFocus) el.paletteHexInput.value = normalized;
  syncColorPalette(activePaletteInput);
}

function normalizeHexInput(value) {
  const raw = String(value || "").trim();
  const shortMatch = raw.match(/^#?([\da-f]{3})$/i);
  if (shortMatch) return `#${shortMatch[1].split("").map((char) => char + char).join("")}`.toLowerCase();
  const longMatch = raw.match(/^#?([\da-f]{6})$/i);
  return longMatch ? `#${longMatch[1]}`.toLowerCase() : "";
}

function setPaletteError(message) {
  if (el.paletteError) el.paletteError.textContent = message;
}
function syncButtonSurfaces() {
  const headerButtonBg = el.headerButtonColor?.value || state.headerButtonColor || defaultHeaderButtonColor();
  const headerButtonText = el.headerButtonTextColor?.value || state.headerButtonTextColor || defaultHeaderButtonTextColor();
  const accentBg = state.themeColor || defaultThemeColor();
  const accentText = state.buttonTextColor || defaultButtonTextColor();
  document.querySelectorAll(".app-header .link-button, .app-header .ghost-button, .app-header .primary-button, .app-header .mobile-menu-button").forEach((button) => {
    button.style.setProperty("background", headerButtonBg, "important");
    button.style.setProperty("background-image", "none", "important");
    button.style.setProperty("color", headerButtonText, "important");
    button.style.removeProperty("box-shadow");
  });
  document.querySelectorAll(".primary-button").forEach((button) => {
    if (!button.closest(".app-header")) {
      button.style.setProperty("background", accentBg, "important");
      button.style.setProperty("color", accentText, "important");
    }
  });
}

function hexToRgbColor(hex) {
  const value = String(hex || "").trim().replace(/^#/, "");
  const normalized = value.length === 3
    ? value.split("").map((char) => char + char).join("")
    : value;
  if (!/^[0-9a-f]{6}$/i.test(normalized)) return null;
  return {
    r: parseInt(normalized.slice(0, 2), 16),
    g: parseInt(normalized.slice(2, 4), 16),
    b: parseInt(normalized.slice(4, 6), 16),
  };
}

function colorWithAlpha(hex, opacity) {
  const rgb = hexToRgbColor(hex);
  if (!rgb) return hex;
  return `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${opacity})`;
}

function relativeLuminance({ r, g, b }) {
  const linear = [r, g, b].map((channel) => {
    const value = channel / 255;
    return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * linear[0] + 0.7152 * linear[1] + 0.0722 * linear[2];
}

function rgbToHsl({ r, g, b }) {
  const red = r / 255;
  const green = g / 255;
  const blue = b / 255;
  const max = Math.max(red, green, blue);
  const min = Math.min(red, green, blue);
  const lightness = (max + min) / 2;
  if (max === min) return { h: 0, s: 0, l: lightness };
  const delta = max - min;
  const saturation = lightness > 0.5 ? delta / (2 - max - min) : delta / (max + min);
  let hue = max === red
    ? (green - blue) / delta + (green < blue ? 6 : 0)
    : max === green
      ? (blue - red) / delta + 2
      : (red - green) / delta + 4;
  hue *= 60;
  return { h: hue, s: saturation, l: lightness };
}

function logoPaletteForHeader(headerColor) {
  const rgb = hexToRgbColor(headerColor) || hexToRgbColor(defaultHeaderColor());
  const luminance = relativeLuminance(rgb);
  const hsl = rgbToHsl(rgb);
  const isYellowHeader = hsl.h >= 38 && hsl.h <= 68 && hsl.s >= 0.35 && hsl.l >= 0.35;
  const isVeryLightNeutral = luminance >= 0.82 && hsl.s <= 0.18;
  if (isYellowHeader) {
    return { disc: "#ffffff", mark: "#28733b", outline: "rgba(17, 24, 39, .48)" };
  }
  if (isVeryLightNeutral) {
    return { disc: "#111827", mark: "#ffc400", outline: "rgba(17, 24, 39, .22)" };
  }
  return {
    disc: "#ffffff",
    mark: "#ffc400",
    outline: luminance > 0.55 ? "rgba(17, 24, 39, .42)" : "rgba(255, 255, 255, .26)",
  };
}
function applySheetLineColorToSvg(svg = el.poolSheet) {
  if (!svg) return;
  const color = state.lineColor || defaultLineColor();
  svg.style.setProperty("--line", color);
  svg.style.setProperty("--soft-line", color);
  svg.querySelectorAll([
    ".sheet-spoke",
    ".sheet-soft",
    ".whist-grid-line",
    ".whist-grid-box",
    ".sheet-border",
    ".five-player-card",
    ".five-guide",
    ".five-inner",
  ].join(",")).forEach((element) => {
    element.setAttribute("stroke", color);
  });
}
// Theme and control synchronization
function applyTheme() {
  state.appearanceMode = state.appearanceMode === "dark" ? "dark" : "light";
  restorePreDashboardGamePalette();
  const dark = state.appearanceMode === "dark";
  const fallbackBg = defaultBackgroundColor();
  const fallbackInk = dark ? "#edf3f8" : "#18202a";
  const fallbackMuted = dark ? "#aeb8c5" : "#667080";
  const fieldTextColor = state.fieldTextColor || defaultFieldTextColor();
  const fallbackPaper = dark ? "#20252c" : "#f5f7fb";
  document.documentElement.dataset.theme = state.appearanceMode;
  document.documentElement.style.setProperty("--accent", state.themeColor || defaultThemeColor());
  document.documentElement.style.setProperty("--button-text", state.buttonTextColor || defaultButtonTextColor());
  document.documentElement.style.setProperty("--header-button-bg", state.headerButtonColor || defaultHeaderButtonColor());
  document.documentElement.style.setProperty("--header-button-text", state.headerButtonTextColor || defaultHeaderButtonTextColor());
  document.documentElement.style.setProperty("--header-text", state.headerTextColor || defaultHeaderTextColor());
  const headerBg = state.headerColor || defaultHeaderColor();
  const logoPalette = logoPaletteForHeader(headerBg);
  document.documentElement.style.setProperty("--header-bg", headerBg);
  if (el.themeColorMeta) el.themeColorMeta.setAttribute("content", headerBg);
  document.documentElement.style.setProperty("--logo-disc", logoPalette.disc);
  document.documentElement.style.setProperty("--logo-mark", logoPalette.mark);
  document.documentElement.style.setProperty("--logo-outline", logoPalette.outline);
  document.documentElement.style.setProperty("--table-bg", state.tableColor || defaultTableColor());
  document.documentElement.style.setProperty("--table-image", tableImageObjectUrl ? `url("${tableImageObjectUrl}")` : "none");
  document.documentElement.style.setProperty("--bg", state.backgroundColor || fallbackBg);
  document.documentElement.style.setProperty("--surface", state.backgroundColor || fallbackBg);
  document.documentElement.style.setProperty("--neu-bg", state.backgroundColor || fallbackBg);
  document.documentElement.style.setProperty("--neu-surface", state.backgroundColor || fallbackBg);
  document.documentElement.style.setProperty("--paper", fallbackPaper);
  document.documentElement.style.setProperty("--cloth-color", state.clothColor || defaultSheetColor());
  document.documentElement.style.setProperty("--cloth-opacity", String(normalizeClothOpacity(state.clothOpacity) / 100));
  const sheetLineColor = state.lineColor || defaultLineColor();
  const textBackdropColor = state.textBackdropColor || defaultTextBackdropColor();
  const textBackdropOpacity = normalizeTextBackdropOpacity(state.textBackdropOpacity);
  const textBackdropAlpha = textBackdropOpacity / 100;
  const textBackdropShadow = state.textBackdropShadow === true;
  document.documentElement.style.setProperty("--sheet-text-backdrop", textBackdropColor);
  document.documentElement.style.setProperty("--sheet-text-backdrop-surface", colorWithAlpha(textBackdropColor, textBackdropAlpha));
  document.documentElement.style.setProperty("--sheet-text-backdrop-opacity", String(textBackdropAlpha));
  document.documentElement.style.setProperty("--sheet-text-backdrop-shadow", textBackdropShadow ? "0 3px 8px rgba(0, 0, 0, 0.34)" : "none");
  document.documentElement.style.setProperty("--sheet-text-backdrop-filter", textBackdropShadow ? "drop-shadow(0 2px 3px rgba(0, 0, 0, 0.34))" : "none");
  document.documentElement.style.setProperty("--field-text-color", fieldTextColor);
  document.documentElement.style.setProperty("--ink", fallbackInk);
  document.documentElement.style.setProperty("--muted", fallbackMuted);
  document.documentElement.style.setProperty("--line", sheetLineColor);
  document.documentElement.style.setProperty("--soft-line", sheetLineColor);
  document.documentElement.style.setProperty("--neu-light", dark ? "#303742" : "#ffffff");
  document.documentElement.style.setProperty("--neu-dark", dark ? "#171b21" : "#a3b1c6");
  document.documentElement.style.setProperty("--neu-modal-bg", dark ? "#252a31" : "#ffffff");
  if (el.themeColor) el.themeColor.value = state.themeColor || defaultThemeColor();
  if (el.buttonTextColor) el.buttonTextColor.value = state.buttonTextColor || defaultButtonTextColor();
  if (el.headerButtonColor) el.headerButtonColor.value = state.headerButtonColor || defaultHeaderButtonColor();
  if (el.headerButtonTextColor) el.headerButtonTextColor.value = state.headerButtonTextColor || defaultHeaderButtonTextColor();
  if (el.headerTextColor) el.headerTextColor.value = state.headerTextColor || defaultHeaderTextColor();
  if (el.headerColor) el.headerColor.value = state.headerColor || defaultHeaderColor();
  if (el.backgroundColor) el.backgroundColor.value = state.backgroundColor || fallbackBg;
  if (el.tableColor) el.tableColor.value = state.tableColor || defaultTableColor();
  if (el.clothColor) el.clothColor.value = state.clothColor || defaultSheetColor();
  if (el.fieldTextColor) el.fieldTextColor.value = state.fieldTextColor || defaultFieldTextColor();
  if (el.textBackdropColor) el.textBackdropColor.value = state.textBackdropColor || defaultTextBackdropColor();
  if (el.lineColor) el.lineColor.value = state.lineColor || defaultLineColor();
  syncClothOpacityControl();
  syncTextBackdropEffectsControls();
  syncAppearanceModeControls();
  syncButtonSurfaces();
  syncColorResetButton();
  if (activePaletteInput) syncColorPalette(activePaletteInput);
  applySheetLineColorToSvg();
  applySheetLineColorToSvg(el.tableSettingsPreviewSheet);
}
function syncControlsFromState() {
  if (el.convention) el.convention.value = state.convention;
  if (el.conventionModalSelect) el.conventionModalSelect.value = state.convention;
  if (el.poolTarget) el.poolTarget.value = String(state.poolTarget);
  if (el.themeColor) el.themeColor.value = state.themeColor;
  if (el.buttonTextColor) el.buttonTextColor.value = state.buttonTextColor;
  if (el.headerButtonColor) el.headerButtonColor.value = state.headerButtonColor;
  if (el.headerButtonTextColor) el.headerButtonTextColor.value = state.headerButtonTextColor;
  if (el.headerTextColor) el.headerTextColor.value = state.headerTextColor;
  if (el.headerColor) el.headerColor.value = state.headerColor;
  if (el.backgroundColor) el.backgroundColor.value = state.backgroundColor;
  if (el.tableColor) el.tableColor.value = state.tableColor;
  if (el.clothColor) el.clothColor.value = state.clothColor;
  if (el.fieldTextColor) el.fieldTextColor.value = state.fieldTextColor || defaultFieldTextColor();
  if (el.textBackdropColor) el.textBackdropColor.value = state.textBackdropColor;
  if (el.lineColor) el.lineColor.value = state.lineColor || defaultLineColor();
  syncClothOpacityControl();
  syncTextBackdropEffectsControls();
  if (activePaletteInput) syncColorPalette(activePaletteInput);
  if (el.scoreCountingMode) el.scoreCountingMode.value = state.scoreCountingMode;
  if (el.poolClosingMode) el.poolClosingMode.value = state.poolClosingMode;
  if (el.playerCount) el.playerCount.value = String(state.players.length);
}

// Game lifecycle and local state mutations
async function openNewGameSetup() {
  closeProfileMenu();
  setMobileSidebarOpen(false);
  if (el.newGameModal?.classList.contains("open")) return;
  if (gameStarted() && !isDurableAccount(currentAuthUser)) {
    const confirmed = await requestAppConfirmation({
      title: "Начать ещё одну партию?",
      message: "Без аккаунта в меню отображается только текущая партия. Старая партия сохранится на этом устройстве и останется доступна по своей ссылке.",
      confirmLabel: "Начать новую",
    });
    if (!confirmed) return;
  }
  // Opening setup is a local UI action. Do not hold the modal behind a slow
  // Firestore flush; every game mutation has already written an autosave.
  if (gameStarted()) saveAutosavedGame();
  newGameSetupSnapshot = gameStarted() ? cloneState() : null;
  newGameSyncSnapshot = newGameSetupSnapshot ? {
    activeSharedGameId,
    restoredSyncMetadata: cloneStateValue(restoredSyncMetadata),
  } : null;
  appViewBeforeOverlay = activeAppView;
  detachRemoteGame();
  state.convention = "Сочи";
  state.poolTarget = 20;
  state.initialPoolTarget = 20;
  state.scoreCountingMode = "live";
  state.poolClosingMode = "each";
  state.players = defaultPlayerNames(3);
  state.pool = [0, 0, 0];
  state.mountain = [0, 0, 0];
  state.whists = state.players.map(() => state.players.map(() => 0));
  state.lifecycleStatus = "active";
  state.completedAt = null;
  state.seats = [];
  state.participants = [];
  state.seatAssignments = [];
  state.creatorParticipantId = null;
  state.scoringRecordCount = 0;
  document.body.classList.remove("game-started", "game-completed");
  renderConventionOptions();
  el.convention.value = "Сочи";
  el.poolTarget.value = "20";
  el.playerCount.value = "3";
  el.scoreCountingMode.value = "live";
  el.poolClosingMode.value = "each";
  renderSetupPlayers();
  updateSetupConventionSummary();
  setOverlayOpen(el.newGameModal, true, el.convention);
}

function cancelNewGameSetup() {
  if (!el.newGameModal?.classList.contains("open")) return;
  setOverlayOpen(el.newGameModal, false);
  if (newGameSetupSnapshot) {
    Object.assign(state, normalizeState(newGameSetupSnapshot));
    activeSharedGameId = newGameSyncSnapshot?.activeSharedGameId || state.gameId;
    restoredSyncMetadata = newGameSyncSnapshot?.restoredSyncMetadata || null;
    document.body.classList.add("game-started");
    document.body.classList.toggle("game-completed", state.lifecycleStatus === "completed");
    restoreState(state);
    if (state.gameId) {
      setGameUrl(state.gameId);
      subscribeRemoteGame(state.gameId);
    }
    showAppView(appViewBeforeOverlay === "home" ? "game" : appViewBeforeOverlay);
  } else {
    document.body.classList.remove("game-started", "game-completed");
    showAppView("home");
  }
  newGameSetupSnapshot = null;
  newGameSyncSnapshot = null;
}

async function startGame() {
  const inputs = [...document.querySelectorAll("[data-player-name]")];
  if (!currentConvention().name.trim()) {
    showMessage("Укажите название конвенции.");
    return;
  }
  state.convention = el.convention.value;
  state.poolTarget = clampNumber(el.poolTarget.value, 1, 1000, 20);
  state.initialPoolTarget = state.poolTarget;
  state.raspassLevel = 0;
  state.themeColor = el.themeColor.value || defaultThemeColor();
  state.buttonTextColor = el.buttonTextColor.value || defaultButtonTextColor();
  state.headerButtonColor = el.headerButtonColor.value || defaultHeaderButtonColor();
  state.headerButtonTextColor = el.headerButtonTextColor.value || defaultHeaderButtonTextColor();
  state.headerTextColor = el.headerTextColor.value || defaultHeaderTextColor();
  state.headerColor = el.headerColor.value || defaultHeaderColor();
  state.backgroundColor = el.backgroundColor.value || defaultBackgroundColor();
  state.tableColor = el.tableColor.value || defaultTableColor();
  state.clothColor = el.clothColor.value || defaultSheetColor();
  state.fieldTextColor = el.fieldTextColor.value || defaultFieldTextColor();
  state.clothOpacity = normalizeClothOpacity(el.clothOpacity?.value);
  state.textBackdropColor = el.textBackdropColor.value || defaultTextBackdropColor();
  state.textBackdropOpacity = normalizeTextBackdropOpacity(el.textBackdropOpacity?.value);
  state.textBackdropShadow = el.textBackdropShadow?.checked === true;
  state.lineColor = el.lineColor.value || defaultLineColor();
  state.scoreCountingMode = el.scoreCountingMode.value === "manual" ? "manual" : "live";
  state.scoresCalculated = state.scoreCountingMode === "live";
  state.poolClosingMode = el.poolClosingMode.value === "total" ? "total" : "each";
  const defaultNames = defaultPlayerNames(inputs.length);
  state.players = inputs.map((input, index) => input.value.trim() || defaultNames[index]);
  state.pool = state.players.map(() => 0);
  state.mountain = state.players.map(() => 0);
  state.whists = state.players.map(() => state.players.map(() => 0));
  state.scoreLog = createScoreLog();
  state.lastScoreDelta = state.players.map(() => 0);
  state.lastChanged = null;
  state.history = [];
  state.lifecycleStatus = "active";
  state.gameTitle = "";
  state.completedAt = null;
  state.seats = [];
  state.participants = [];
  state.seatAssignments = [];
  state.creatorParticipantId = null;
  state.scoringRecordCount = 0;
  state.conventionStatsId = standardConventionNames().includes(state.convention) ? `standard:${state.convention === "Сочи" ? "sochi" : state.convention === "Питер" ? "piter" : "rostov"}` : `custom:${conventionProfileId(currentConvention())}`;
  ensureSeatModel();
  state.gameId = generateGameToken();
  state.remoteUpdatedAt = Date.now();
  activeSharedGameId = state.gameId;
  restoredSyncMetadata = null;
  lastStagedRemoteState = null;
  storeLastSharedGameId(activeSharedGameId);
  undoStack = [];
  redoStack = [];
  setGameUrl(activeSharedGameId);
  document.body.classList.add("game-started");
  document.body.classList.remove("game-completed");
  setOverlayOpen(el.newGameModal, false);
  newGameSetupSnapshot = null;
  newGameSyncSnapshot = null;
  closeConventionModal();
  applyTheme();
  renderConventionPanel();
  hydrateSelectors();
  renderRoundRows();
  refresh();
  showAppView("game");
  saveAutosavedGame({ type: "game-created", payload: {} });
  window.clearTimeout(remoteSaveTimer);
  remoteSaveTimer = null;
  // The very first remote snapshot is part of creating a shared game. Wait for
  // it here so the sidebar never points at a game document that does not exist
  // yet. The local autosave above still protects offline starts.
  await saveRemoteGame({ forceCreate: true });
  shouldUnhideCurrentGame = true;
  if (isDurableAccount(currentAuthUser)) {
    upsertAccountGameOptimistically(currentAccountGameSummary());
    void rememberCurrentGameNow({ unhide: true }).catch((error) => {
      logger.warn("New game index update failed", { reason: error?.message });
    });
  } else {
    renderSidebarGames();
  }
  showMessage("");
  launchSuitFirework(fullPoolTarget());
  window.scrollTo({ top: 0, behavior: "smooth" });
  if (seatChooserPromptedGameId !== (state.gameId || "local")) openSeatChooser();
}

function restorePreDashboardGamePalette() {
  if (state.appearanceMode === "dark") return;
  const isDashboardDefault = [
    [state.themeColor, "#1890ff"],
    [state.buttonTextColor, "#ffffff"],
    [state.headerButtonColor, "#1890ff"],
    [state.headerButtonTextColor, "#ffffff"],
    [state.headerTextColor, "#23282f"],
    [state.headerColor, "#ffffff"],
    [state.backgroundColor, "#f0f2f5"],
  ].every(([actual, expected]) => !actual || String(actual).toLowerCase() === expected);
  if (!isDashboardDefault) return;
  state.themeColor = "#2b313a";
  state.headerButtonColor = "#2b313a";
  state.backgroundColor = "#ffffff";
}

function hydrateSelectors() {
  const options = state.players.map((name, index) => `<option value="${index}">${escapeHtml(name)}</option>`).join("");
  el.declarer.innerHTML = options;
  el.manualPlayer.innerHTML = options;
  el.manualTarget.innerHTML = options;
  if (state.players.length > 1) el.manualTarget.value = "1";
  renderDeclarerButtons();
  renderContractButtons();
}

function renderDeclarerButtons() {
  el.declarerButtons.innerHTML = state.players.map((name, index) => (
    `<button type="button" data-declarer="${index}" class="${Number(el.declarer.value || 0) === index ? "active" : ""}">${escapeHtml(name)}</button>`
  )).join("");
}

function renderMisereReviewPlayers() {
  if (!el.misereReviewPlayers) return;
  const declarer = Number(el.declarer.value || 0);
  el.misereReviewPlayers.innerHTML = state.players.map((name, index) => (
    `<button type="button" class="misere-review-player-name ${declarer === index ? "active" : ""}" ${declarer === index ? "aria-current=\"true\"" : ""} disabled>${escapeHtml(name)}</button>`
  )).join("");
}

function renderContractButtons() {
  const values = [6, 7, 8, 9, 10];
  const minimum = minimumContractForRaspassExit();
  if (Number(el.contract.value || 6) < minimum) el.contract.value = String(minimum);
  el.contractButtons.innerHTML = values.map((value) => (
    `<button type="button" data-contract="${value}" class="${Number(el.contract.value || 6) === value ? "active" : ""}" ${value < minimum ? "disabled" : ""}>${value}</button>`
  )).join("");
}

function renderRoundRows() {
  const type = el.gameType.value;
  const isRaspass = el.gameType.value === "Распасы";
  const isMisere = el.gameType.value === "Мизер";
  const isManual = el.gameType.value === "Ручной ввод";
  const declarer = Number(el.declarer.value || 0);
  const restingPlayer = autoRestingPlayer(declarer);
  const showDeclarer = type === "Взятки" || isMisere;
  const showContract = type === "Взятки";
  el.recordModal.classList.toggle("raspass-record", isRaspass);
  el.recordModal.classList.toggle("misere-record", isMisere);
  if (showContract) renderContractButtons();
  el.declarerField.hidden = !showDeclarer;
  el.contractField.hidden = !showContract;
  el.declarer.disabled = !showDeclarer;
  el.contract.disabled = !showContract;
  el.recordDetailsTitle.textContent = isManual ? "Ручной ввод" : "Кто играет";
  el.roundStepTitle.textContent = isMisere ? "Взятки в мизере" : isRaspass ? `Взятки в распасах ${format(raspassContract())}` : "Висты и взятки";
  el.roundRoleColumn.textContent = isMisere || isRaspass ? "Роль" : "Вист";
  el.roundTrickColumn.textContent = isMisere ? "Результат" : "Взятки";
  el.misereCardsPanel.hidden = !isMisere;
  el.manualPanel.style.display = isManual ? "grid" : "none";
  updateManualTargetState();

  el.roundRows.innerHTML = "";
  el.roundRows.classList.toggle("misere-result-only", isMisere);
  if (isMisere) {
    const row = document.createElement("div");
    row.className = "round-row misere-result-row";
    row.innerHTML = `
      <strong>${escapeHtml(state.players[declarer])}</strong>
      <span class="role-pill">Играет</span>
      <input type="hidden" data-role="${declarer}" value="Играет">
      <span class="trick-label">Результат мизера</span>
      <div class="trick-picker misere-result-picker" data-picker="${declarer}">
        <button type="button" class="misere-played-button" data-trick-button="${declarer}" data-value="0">Сыграл</button>
        ${Array.from({ length: 10 }, (_, offset) => {
          const value = offset + 1;
          return `<button type="button" data-trick-button="${declarer}" data-value="${value}">${value}</button>`;
        }).join("")}
        <input data-tricks="${declarer}" data-misere-result-required="true" type="hidden" value="0">
      </div>
    `;
    el.roundRows.appendChild(row);
    state.players.forEach((_, index) => {
      if (index === declarer) return;
      const hidden = document.createElement("div");
      hidden.hidden = true;
      hidden.innerHTML = `
        <input type="hidden" data-role="${index}" value="${index === restingPlayer ? "Отдыхает" : "Пас"}">
        <input type="hidden" data-tricks="${index}" value="0">
      `;
      el.roundRows.appendChild(hidden);
    });
    syncRecordTitle();
    updateTrickValidation();
    return;
  }
  state.players.forEach((player, index) => {
    const row = document.createElement("div");
    row.className = "round-row";
    const roles = isRaspass
      ? state.players.length === 3 ? ["Играет"] : ["Играет", "Отдыхает"]
      : state.players.length === 3 ? ["Пас", "Вист", "Полвиста"] : ["Пас", "Вист", "Полвиста", "Отдыхает"];
    const isDeclarer = !isManual && !isRaspass && index === declarer;
    const isAutoResting = !isManual && !isRaspass && isMisere && index === restingPlayer;
    const isMisereResting = isMisere && isAutoResting && index !== declarer;
    const defaultRole = isMisere
      ? index === declarer ? "Играет" : isMisereResting ? "Отдыхает" : "Пас"
      : isRaspass ? "Играет" : state.players.length === 3 ? "Вист" : "Пас";
    const roleMarkup = isMisere
      ? `<span class="role-pill">${roleLabel(defaultRole)}</span><input type="hidden" data-role="${index}" value="${defaultRole}">`
      : isRaspass && state.players.length === 3
      ? `<span class="role-pill">Играет</span><input type="hidden" data-role="${index}" value="Играет">`
      : isDeclarer
      ? `<span class="role-pill">Играет</span><input type="hidden" data-role="${index}" value="Играет">`
      : `<div class="role-buttons" data-role-buttons="${index}">
          ${roles.map((role) => `<button type="button" data-role-button="${index}" data-role="${role}" class="${role === defaultRole ? "active" : ""}" ${isManual ? "disabled" : ""}>${roleLabel(role)}</button>`).join("")}
          <input type="hidden" data-role="${index}" value="${defaultRole}">
        </div>`;
    const showUnderThree = type === "Взятки" && isDeclarer && currentConvention().underThreeLoss;
    if (showUnderThree) row.classList.add("has-under-three");
    const underThreeMarkup = showUnderThree
      ? `<button type="button" class="under-three-button" data-under-three="${index}">Уход без трёх</button>`
      : "";
    const roleLineMarkup = showUnderThree
      ? `<div class="role-line">${roleMarkup}${underThreeMarkup}</div>`
      : roleMarkup;
    const restingPicker = restingTricksAllowed(defaultRole);
    const tricksDisabled = isManual || (defaultRole === "Отдыхает" && !restingPicker);
    row.innerHTML = `
      <strong>${escapeHtml(player)}</strong>
      ${roleLineMarkup}
      <span class="trick-label">Количество взяток</span>
      <div class="trick-picker ${restingPicker ? "resting-tricks" : ""}" data-picker="${index}">
        ${trickButtonsMarkup(index, restingPicker ? 2 : 10, tricksDisabled)}
        <input data-tricks="${index}" type="hidden" value="0">
      </div>
    `;
    el.roundRows.appendChild(row);
  });
  applyDefaultContractTricks();
  applyDefaultWhistTricks();
  syncTrickPickerStates();
  syncRecordTitle();
  updateTrickValidation();
}

function restingTricksAllowed(role) {
  if (role !== "Отдыхает" || state.players.length < 4) return false;
  if (el.gameType.value === "Взятки") return currentConvention().restingTalonPool === "yes";
  if (el.gameType.value === "Распасы") {
    const convention = currentConvention();
    return convention.raspassTalonMode !== "closed" && convention.restingRaspassMountain === "yes";
  }
  return false;
}

function trickButtonsMarkup(index, max, disabled) {
  return Array.from({ length: max + 1 }, (_, value) => (
    `<button type="button" data-trick-button="${index}" data-value="${value}" ${value === 0 ? "class=\"active\"" : ""} ${disabled ? "disabled" : ""}>${value}</button>`
  )).join("");
}

function applyDefaultContractTricks() {
  if (el.gameType.value !== "Взятки") return;
  const declarer = Number(el.declarer.value || 0);
  const contract = clampNumber(el.contract.value, 6, 10, 6);
  const input = document.querySelector(`[data-tricks="${declarer}"]`);
  if (!input || input.disabled) return;
  setTrickValueSilently(declarer, contract);
  input.dataset.touched = "true";
}

function applyDefaultWhistTricks() {
  if (el.gameType.value !== "Взятки") return;
  const declarer = Number(el.declarer.value || 0);
  const contract = clampNumber(el.contract.value, 6, 10, 6);
  const roles = getRoles();
  const whisters = roles
    .map((role, index) => role === "Вист" && index !== declarer ? index : -1)
    .filter((index) => index >= 0);
  const defenders = roles
    .map((role, index) => role !== "Играет" && role !== "Отдыхает" && index !== declarer ? index : -1)
    .filter((index) => index >= 0);
  defenders.forEach((index) => {
    const input = document.querySelector(`[data-tricks="${index}"]`);
    if (input && input.dataset.touched !== "true") setTrickValueSilently(index, 0);
  });
  if (whisters.length === 0) return;

  const untouchedWhisters = whisters.filter((index) => {
    const input = document.querySelector(`[data-tricks="${index}"]`);
    return input && input.dataset.touched !== "true";
  });
  let remaining = 10 - contract - sum(whisters
    .filter((index) => !untouchedWhisters.includes(index))
    .map((index) => Number(document.querySelector(`[data-tricks="${index}"]`)?.value || 0)));

  untouchedWhisters.forEach((index, order) => {
    const input = document.querySelector(`[data-tricks="${index}"]`);
    if (!input) return;
    const slotsLeft = untouchedWhisters.length - order;
    const value = whisters.length === 2 && remaining === 4
      ? 2
      : Math.max(0, Math.min(10, Math.ceil(remaining / Math.max(slotsLeft, 1))));
    setTrickValueSilently(index, value);
    remaining -= value;
  });
}

function roleLabel(role) {
  return role === "Отдыхает" ? "Отдых" : role;
}

function autoRestingPlayer(declarer) {
  if (state.players.length !== 5) return -1;
  return (declarer + 1) % state.players.length;
}

function selectDeclarer(event) {
  const button = event.target.closest("[data-declarer]");
  if (!button) return;
  el.declarer.value = button.dataset.declarer;
  renderDeclarerButtons();
  renderMisereReviewPlayers();
  renderRoundRows();
}

function selectContract(event) {
  const button = event.target.closest("[data-contract]");
  if (!button) return;
  el.contract.value = button.dataset.contract;
  renderContractButtons();
  applyDefaultContractTricks();
  applyDefaultWhistTricks();
  syncTrickPickerStates();
  updateTrickValidation();
}

const overlayReturnFocus = new WeakMap();

function managedOverlays() {
  return [
    el.newGameModal,
    el.colorSettingsDrawer,
    el.conventionModal,
    el.rulesModal,
    el.recordModal,
    el.addPoolModal,
    el.scoreConfirmModal,
    el.accountModal,
    el.appConfirmModal,
    el.renameGameModal
  ].filter(Boolean);
}

function syncOverlayBodyState() {
  const hasOpenModal = managedOverlays().some((overlay) => (
    overlay !== el.colorSettingsDrawer && overlay.classList.contains("open")
  ));
  document.body.classList.toggle("dialog-open", hasOpenModal);
}

function focusableElements(container) {
  return [...container.querySelectorAll(
    'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
  )].filter((item) => !item.hidden && item.getAttribute("aria-hidden") !== "true" && item.getClientRects().length);
}

// Overlays, focus management, and record wizard controllers
function setOverlayOpen(container, open, focusTarget = null) {
  if (!container) return;
  const wasOpen = container.classList.contains("open");
  if (open === wasOpen) return;

  if (open) {
    if (document.activeElement instanceof HTMLElement) {
      overlayReturnFocus.set(container, document.activeElement);
    }
    container.classList.add("open");
    container.setAttribute("aria-hidden", "false");
    syncOverlayBodyState();
    requestAnimationFrame(() => {
      const target = focusTarget || focusableElements(container)[0];
      target?.focus({ preventScroll: true });
    });
    return;
  }

  container.classList.remove("open");
  container.setAttribute("aria-hidden", "true");
  syncOverlayBodyState();
  const returnFocus = overlayReturnFocus.get(container);
  overlayReturnFocus.delete(container);
  if (returnFocus?.isConnected) {
    requestAnimationFrame(() => {
      const target = returnFocus.getClientRects().length > 0 ? returnFocus : el.mobileMenuButton;
      target?.focus({ preventScroll: true });
    });
  }
}

function trapOpenOverlayFocus(event) {
  if (event.key !== "Tab") return;
  const overlay = managedOverlays().reverse().find((item) => item.classList.contains("open"));
  if (!overlay) return;
  const focusable = focusableElements(overlay);
  if (!focusable.length) return;
  const first = focusable[0];
  const last = focusable[focusable.length - 1];
  if (event.shiftKey && (document.activeElement === first || !overlay.contains(document.activeElement))) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus();
  }
}

function closeTopOverlay() {
  const overlay = managedOverlays().reverse().find((item) => item.classList.contains("open"));
  if (!overlay) {
    closeMobileMenu();
    return;
  }
  if (overlay === el.appConfirmModal) settleAppConfirmation(false);
  else if (overlay === el.renameGameModal) closeRenameGameDialog();
  else if (overlay === el.scoreConfirmModal) closeScoreConfirmation();
  else if (overlay === el.addPoolModal) closeAddPoolModal();
  else if (overlay === el.recordModal) closeRecordWizard();
  else if (overlay === el.newGameModal) cancelNewGameSetup();
  else if (overlay === el.rulesModal) closeRulesModal();
  else if (overlay === el.conventionModal) closeConventionModal();
  else if (overlay === el.colorSettingsDrawer) closeColorSettings();
  else if (overlay === el.accountModal) closeAccountModal();
}

function installUiBackGuard() {
  if (uiBackGuardInstalled || !window.history?.pushState) return;
  uiBackGuardInstalled = true;
  uiBackGuardUrl = window.location.href;
  window.history.replaceState({ ...(window.history.state || {}), preferansUiGuardDepth: 0 }, "", uiBackGuardUrl);
  window.history.pushState({ ...(window.history.state || {}), preferansUiGuardDepth: 1 }, "", uiBackGuardUrl);
  window.history.pushState({ ...(window.history.state || {}), preferansUiGuardDepth: 2 }, "", uiBackGuardUrl);
  window.addEventListener("popstate", handleUiBrowserBack);
}

function handleUiBrowserBack() {
  const depth = Number(window.history.state?.preferansUiGuardDepth || 0);
  if (uiBackExitInProgress) {
    uiBackExitInProgress = false;
    window.history.back();
    return;
  }
  if (consumeTopUiLayer()) {
    rearmUiBackGuard(depth);
    return;
  }
  if (depth === 0) {
    rearmUiBackGuard(0);
    return;
  }
  uiBackExitInProgress = true;
  window.history.back();
}

function rearmUiBackGuard(currentDepth = 0) {
  const url = uiBackGuardUrl || window.location.href;
  for (let depth = Math.max(0, currentDepth) + 1; depth <= 2; depth += 1) {
    window.history.pushState({ ...(window.history.state || {}), preferansUiGuardDepth: depth }, "", url);
  }
}

function consumeTopUiLayer() {
  if (el.colorPalette && !el.colorPalette.hidden) {
    closeColorPalette();
    return true;
  }

  const overlay = managedOverlays().reverse().find((item) => item.classList.contains("open"));
  if (overlay === el.recordModal) {
    const steps = wizardSteps();
    if (steps.indexOf(wizardStep) > 0) previousStep();
    else closeRecordWizard();
    return true;
  }
  if (overlay) {
    closeTopOverlay();
    return true;
  }

  if (el.shareQrPopover && !el.shareQrPopover.hidden) {
    hideShareQrPopover();
    return true;
  }
  if (document.body.classList.contains("sidebar-mobile-open")) {
    setMobileSidebarOpen(false);
    return true;
  }
  if (closeGameActionsMenu({ restoreFocus: true })) return true;
  if (activeAppView === "account" || activeAppView === "settings") {
    returnFromAppPage();
    return true;
  }
  if (el.appHeader?.classList.contains("menu-open")) {
    closeMobileMenu();
    return true;
  }
  return false;
}

function requestAppConfirmation({ title, message, confirmLabel, danger = false }) {
  if (pendingAppConfirmation) settleAppConfirmation(false);
  el.appConfirmTitle.textContent = title;
  el.appConfirmMessage.textContent = message;
  el.confirmAppConfirmButton.textContent = confirmLabel;
  el.appConfirmPanel.classList.toggle("is-danger", danger);
  return new Promise((resolve) => {
    pendingAppConfirmation = resolve;
    setOverlayOpen(el.appConfirmModal, true, el.cancelAppConfirmButton);
  });
}

function settleAppConfirmation(confirmed) {
  if (!pendingAppConfirmation) return;
  const resolve = pendingAppConfirmation;
  pendingAppConfirmation = null;
  setOverlayOpen(el.appConfirmModal, false);
  if (confirmed) closeMobileMenu();
  resolve(Boolean(confirmed));
}

function openRecordWizard(type = "") {
  if (isGameReadOnly() || calculateTotals().every((total) => total.closed)) return;
  if (!gameStarted()) return;
  const requestedType = typeof type === "string" ? type : "";
  const allowedTypes = new Set(["Взятки", "Распасы", "Мизер", "Ручной ввод"]);
  wizardStep = 1;
  el.gameType.value = allowedTypes.has(requestedType) ? requestedType : "";
  resetMisereCards();
  syncTypeChoices();
  setWizardStep(el.gameType.value ? firstStepAfterType() : 1);
  renderRoundRows();
  setOverlayOpen(el.recordModal, true, el.closeRecordButton);
}

function closeRecordWizard() {
  setOverlayOpen(el.recordModal, false);
  showRecordValidation("");
  showMessage("");
}

function selectPossibleGame(event) {
  if (isGameReadOnly()) return;
  const card = event.target.closest("[data-record-type]");
  if (!card || !el.possibleGamesList?.contains(card)) return;
  openRecordWizard(card.dataset.recordType || "");
}

function isStandalonePwa() {
  return window.matchMedia?.("(display-mode: standalone)")?.matches || window.navigator.standalone === true;
}

function handleBeforeInstallPrompt(event) {
  event.preventDefault();
  deferredInstallPrompt = event;
  syncInstallAppButton();
}

function handleAppInstalled() {
  deferredInstallPrompt = null;
  syncInstallAppButton();
}

function syncInstallAppButton() {
  const available = Boolean(deferredInstallPrompt) && !isStandalonePwa();
  if (el.installAppFooter) el.installAppFooter.classList.toggle("has-install-action", available);
  if (el.installAppButton) el.installAppButton.hidden = !available;
}

async function installApp() {
  if (!deferredInstallPrompt || isStandalonePwa()) {
    syncInstallAppButton();
    return;
  }
  const promptEvent = deferredInstallPrompt;
  deferredInstallPrompt = null;
  syncInstallAppButton();
  promptEvent.prompt();
  try {
    await promptEvent.userChoice;
  } finally {
    syncInstallAppButton();
  }
}
function openColorSettings() {
  syncInstallAppButton();
  appViewBeforeOverlay = activeAppView;
  navigateAppView("settings");
}

function toggleMobileMenu() {
  const open = !el.appHeader?.classList.contains("menu-open");
  setMobileMenuOpen(open);
}

function closeMobileMenu() {
  setMobileMenuOpen(false);
}

function setMobileMenuOpen(open) {
  if (!el.appHeader || !el.mobileMenuButton) return;
  el.appHeader.classList.toggle("menu-open", Boolean(open));
  el.mobileMenuButton.setAttribute("aria-expanded", open ? "true" : "false");
  el.mobileMenuButton.setAttribute("aria-label", open ? "Закрыть меню" : "Открыть меню");
}

function registerServiceWorker() {
  if (!("serviceWorker" in navigator)) return;
  const protocol = window.location.protocol;
  const local = ["localhost", "127.0.0.1"].includes(window.location.hostname);
  if (local) {
    void navigator.serviceWorker.getRegistrations().then((registrations) =>
      Promise.all(registrations.map((registration) => registration.unregister()))
    ).catch(() => {});
    if ("caches" in window) {
      void caches.keys().then((keys) => Promise.all(
        keys.filter((key) => key.startsWith("preference-pwa-")).map((key) => caches.delete(key))
      )).catch(() => {});
    }
    return;
  }
  if (protocol !== "https:" && !local) return;
  window.addEventListener("load", async () => {
    const hadController = Boolean(navigator.serviceWorker.controller);
    let reloadingForUpdate = false;
    navigator.serviceWorker.addEventListener("controllerchange", () => {
      if (!hadController || reloadingForUpdate) return;
      reloadingForUpdate = true;
      window.location.reload();
    });
    try {
      const registration = await navigator.serviceWorker.register("/sw.js?v=173", { updateViaCache: "none" });
      await registration.update();
    } catch {}
  });
}
function closeColorSettings() {
  returnFromAppPage();
}

function openConventionModal({ createCustom = false } = {}) {
  if (gameStarted() && (isGameReadOnly() || calculateTotals().every((total) => total.closed))) {
    showMessage(isGameReadOnly() ? "Завершённая партия доступна только для просмотра." : "Сначала добавьте следующую пулю или завершите партию.");
    return;
  }
  conventionDraft = cloneConvention(currentConvention());
  if (createCustom) conventionDraft.name = "Своя конвенция";
  conventionEditSnapshot = JSON.stringify(conventionDraft);
  conventionDraftDirty = createCustom;
  renderConventionPanel();
  setOverlayOpen(el.conventionModal, true, el.closeConventionButton);
}

async function closeConventionModal() {
  if (!el.conventionModal?.classList.contains("open")) return;
  if (conventionDraftDirty) {
    const confirmed = await requestAppConfirmation({
      title: "Закрыть без сохранения?",
      message: "Изменения конвенции не сохранены и будут потеряны.",
      confirmLabel: "Закрыть"
    });
    if (!confirmed) return;
  }
  cancelConventionChanges();
}

function cancelConventionChanges() {
  setOverlayOpen(el.conventionModal, false);
  conventionEditSnapshot = null;
  conventionDraft = null;
  conventionDraftDirty = false;
  renderConventionOptions();
  updateSetupConventionSummary();
}

async function saveConventionChanges() {
  if (!conventionDraft) return;
  const next = cloneConvention(conventionDraft);
  const unchangedStandard = standardConventionNames().includes(next.name)
    && JSON.stringify(next) === JSON.stringify(STANDARD_CONVENTIONS[next.name]);
  if (!unchangedStandard) next.name = uniqueConventionName(next.name || "Своя конвенция", state.customConventions.find((item) => item.name === next.name));
  const changedDuringGame = gameStarted() && JSON.stringify(next) !== JSON.stringify(currentConvention());
  if (changedDuringGame) {
    const confirmed = await requestAppConfirmation({
      title: "Изменение конвенции",
      message: "Итоговый счёт партии будет пересчитан по новым параметрам. Уже внесённые записи в пулю, гору и висты останутся как записаны.",
      confirmLabel: "Применить",
    });
    if (!confirmed) return;
  }
  const index = state.customConventions.findIndex((item) => item.name === next.name);
  if (index >= 0) state.customConventions[index] = next;
  else if (!unchangedStandard) state.customConventions.push(next);
  state.convention = next.name;
  conventionDraftDirty = false;
  cancelConventionChanges();
  queueProfileConventionsSave();
  refresh();
  if (gameStarted()) saveAutosavedGame({ type: "convention-changed", payload: { convention: state.convention } });
}
function openRulesModal() {
  renderCurrentConventionRules();
  setOverlayOpen(el.rulesModal, true, el.closeRulesButton);
}

function navigateRulesSection(event) {
  const link = event.target.closest('a[href^="#rules-"]');
  if (!link) return;
  const target = el.rulesModal.querySelector(link.getAttribute("href"));
  const content = el.rulesModal.querySelector(".rules-content");
  const nav = el.rulesModal.querySelector(".rules-nav");
  if (!target || !content || !nav) return;
  event.preventDefault();
  const contentRect = content.getBoundingClientRect();
  const targetRect = target.getBoundingClientRect();
  content.scrollTop += targetRect.top - contentRect.top - 16;
}

function renderCurrentConventionRules() {
  if (!el.currentConventionRules) return;
  const convention = currentConvention();
  const whist = convention.declarerRemizWhistMode === "greedy" ? "жлобский" : "джентльменский";
  const responsibility = convention.whistResponsibility === "full" ? "ответственный" : "полуответственный";
  const raspass = convention.raspassScoringMode === "rostov-whist"
    ? "минимум взяток получает ростовские висты"
    : `взятки пишутся в гору по прогрессии ${progressionNotation(convention.raspassProgression)}`;
  const zeroTricks = convention.raspassZeroTricksPoolPoints > 0
    ? `Ноль взяток на распасах: +${format(convention.raspassZeroTricksPoolPoints)} в пулю.`
    : "За ноль взяток на распасах запись в пулю не делается.";
  el.currentConventionRules.innerHTML = `<p><strong>${escapeHtml(convention.name)}</strong></p><ul><li>Ремиз: ${whist}; вист: ${responsibility}.</li><li>Распасы: ${escapeHtml(raspass)}.</li><li>${zeroTricks}</li><li>Единица пули: ${format(convention.poolUnit)} вистов; единица горы: ${format(convention.mountainUnit)}.</li><li>${convention.gameWinWriteMode === "mountain-first" ? "Сыгранная игра сначала уменьшает гору." : "Сыгранная игра записывается в пулю."}</li></ul>`;
}

function closeRulesModal() {
  setOverlayOpen(el.rulesModal, false);
}

function selectType(event) {
  const button = event.target.closest(".type-choice");
  if (!button) return;
  el.gameType.value = button.dataset.type;
  resetMisereCards();
  syncTypeChoices();
  renderRoundRows();
  setWizardStep(firstStepAfterType());
}

function syncTypeChoices() {
  [...el.typeChoices.querySelectorAll(".type-choice")].forEach((item) => {
    item.classList.toggle("active", item.dataset.type === el.gameType.value);
  });
}

function nextStep() {
  if (!el.gameType.value) return;
  const misereCardCount = selectedMisereCards().length;
  if (el.gameType.value === "Мизер" && wizardStep === 3 && misereCardCount > 0 && misereCardCount < 10) {
    showRecordValidation(`Укажите все 10 карт или очистите выбор. Сейчас выбрано: ${misereCardCount}.`);
    return;
  }
  const steps = wizardSteps();
  const index = steps.indexOf(wizardStep);
  setWizardStep(steps[Math.min(steps.length - 1, index + 1)]);
}

function previousStep() {
  const steps = wizardSteps();
  const index = steps.indexOf(wizardStep);
  if (index === 1) {
    el.gameType.value = "";
    resetMisereCards();
    syncTypeChoices();
    renderRoundRows();
    setWizardStep(1);
    return;
  }
  setWizardStep(steps[Math.max(0, index - 1)]);
}

function setWizardStep(step) {
  const steps = wizardSteps();
  wizardStep = steps.includes(step) ? step : steps[0];
  el.recordModal?.classList.toggle("is-misere-flow", el.gameType.value === "Мизер");
  if (wizardStep === 3 && el.gameType.value === "Мизер") {
    renderMisereReviewPlayers();
    renderMisereReviewCards();
  }
  document.querySelectorAll(".wizard-step").forEach((section) => {
    if (section.dataset.step === "round") {
      section.hidden = wizardStep !== trickWizardStep();
    } else if (section.dataset.step === "3") {
      section.hidden = el.gameType.value !== "Мизер" || wizardStep !== 3;
    } else {
      section.hidden = Number(section.dataset.step) !== wizardStep;
    }
  });
  [el.stepDot1, el.stepDot2, el.stepDot3, el.stepDot4].forEach((dot, index) => {
    dot.hidden = index >= steps.length;
    dot.textContent = String(index + 1);
    dot.classList.toggle("active", index === steps.indexOf(wizardStep));
  });
  const currentIndex = steps.indexOf(wizardStep);
  const isLastStep = currentIndex === steps.length - 1;
  el.prevStepButton.style.display = currentIndex === 0 ? "none" : "";
  el.nextStepButton.style.display = isLastStep ? "none" : "";
  el.addButton.style.display = el.gameType.value && isLastStep ? "" : "none";
  syncRecordTitle();
  resetRecordHorizontalScroll();
  if (wizardStep !== trickWizardStep()) showRecordValidation("");
  updateTrickValidation();
}

function syncRecordTitle() {
  if (wizardStep === 2) {
    el.recordTitle.textContent = el.recordDetailsTitle.textContent || "Кто играет";
  } else if (wizardStep === trickWizardStep()) {
    el.recordTitle.textContent = el.roundStepTitle.textContent || "Висты и взятки";
  } else if (wizardStep === 3 && el.gameType.value === "Мизер") {
    el.recordTitle.textContent = "Карты мизера";
  } else {
    el.recordTitle.textContent = "Тип записи";
  }
}

function wizardSteps() {
  if (!el.gameType.value) return [1];
  if (el.gameType.value === "Ручной ввод") return [1, 2];
  if (el.gameType.value === "Распасы") return [1, 3];
  if (el.gameType.value === "Мизер") return [1, 2, 3, 4];
  return [1, 2, 3];
}

function trickWizardStep() {
  return el.gameType.value === "Мизер" ? 4 : 3;
}

function firstStepAfterType() {
  const steps = wizardSteps();
  return steps[1] || steps[0];
}

const CLASSIC_CARD_SUITS = {
  "♠": { slug: "spade", name: "пик", label: "Пики" },
  "♣": { slug: "club", name: "треф", label: "Трефы" },
  "♦": { slug: "diamond", name: "бубен", label: "Бубны" },
  "♥": { slug: "heart", name: "червей", label: "Червы" },
};

function classicCardMarkup(card) {
  const [symbol, rank] = String(card || "").split(" ");
  const suit = CLASSIC_CARD_SUITS[symbol] || CLASSIC_CARD_SUITS["♠"];
  const rankSlug = String(rank).toLowerCase();
  return `<img class="classic-card-art" src="/cards/classic/${suit.slug}-${escapeHtml(rankSlug)}.png" width="203" height="288" alt="" aria-hidden="true"><span class="classic-card-state" aria-hidden="true"><span class="ui-icon" data-icon="check"></span></span>`;
}

function resetRecordHorizontalScroll() {
  const reset = () => {
    const panel = el.recordModal?.querySelector(".modal-panel");
    const currentSection = el.recordModal?.querySelector(".wizard-step:not([hidden])");
    if (panel) panel.scrollLeft = 0;
    if (currentSection) currentSection.scrollLeft = 0;
  };
  reset();
  requestAnimationFrame(reset);
}

function decorateClassicCardButton(button, card) {
  const [symbol, rank] = String(card || "").split(" ");
  const suit = CLASSIC_CARD_SUITS[symbol] || CLASSIC_CARD_SUITS["♠"];
  button.classList.add("classic-playing-card", `classic-playing-card-${suit.slug}`);
  button.dataset.suit = suit.slug;
  button.dataset.rank = rank;
  button.setAttribute("aria-label", `${rank} ${suit.name}`);
  button.setAttribute("aria-pressed", String(button.classList.contains("active") || button.classList.contains("crossed")));
  button.innerHTML = classicCardMarkup(card);
}

function decorateInitialMisereCards() {
  if (!el.misereCardsPanel) return;
  el.misereCardsPanel.querySelectorAll("[data-misere-card]").forEach((button) => {
    decorateClassicCardButton(button, button.dataset.misereCard);
  });
  el.misereCardsPanel.querySelectorAll(".misere-card-row").forEach((row) => {
    const button = row.querySelector("[data-misere-card]");
    const [symbol] = String(button?.dataset.misereCard || "").split(" ");
    const suit = CLASSIC_CARD_SUITS[symbol];
    const label = row.querySelector(":scope > span");
    if (label && suit) {
      label.className = "misere-suit-label";
      label.textContent = suit.label;
    }
  });
  updateMisereCardsCounter();
}

function renderRulesCardExamples() {
  document.querySelectorAll("[data-rules-cards]").forEach((hand) => {
    const cards = String(hand.dataset.rulesCards || "").split(",").map((card) => card.trim()).filter(Boolean);
    hand.innerHTML = cards.map((card) => {
      const [symbol, rank] = card.split(" ");
      const suit = CLASSIC_CARD_SUITS[symbol] || CLASSIC_CARD_SUITS["♠"];
      return `<span class="classic-playing-card rules-playing-card classic-playing-card-${suit.slug}" role="img" aria-label="${escapeHtml(rank)} ${escapeHtml(suit.name)}">${classicCardMarkup(card)}</span>`;
    }).join("");
  });
}

function toggleMisereCard(event) {
  const button = event.target.closest("[data-misere-card]");
  if (!button) return;
  const selected = selectedMisereCards();
  if (!button.classList.contains("active") && selected.length >= 10) {
    showRecordValidation("В руке игрока ровно 10 карт. Снимите одну из выбранных карт, чтобы заменить её.");
    return;
  }
  button.classList.toggle("active");
  button.setAttribute("aria-pressed", String(button.classList.contains("active")));
  updateMisereCardsCounter();
  showRecordValidation("");
  renderMisereReviewCards();
}

function toggleMisereReviewCard(event) {
  const button = event.target.closest("[data-misere-review-card]");
  if (!button || button.disabled || !button.classList.contains("active")) return;
  button.classList.toggle("crossed");
  button.setAttribute("aria-pressed", String(button.classList.contains("crossed")));
  resetRecordHorizontalScroll();
}

function resetMisereCards() {
  el.misereCardsPanel.querySelectorAll("[data-misere-card]").forEach((button) => {
    button.classList.remove("active");
    button.setAttribute("aria-pressed", "false");
  });
  updateMisereCardsCounter();
  if (el.misereReviewCards) el.misereReviewCards.innerHTML = "";
}

function selectedMisereCards() {
  return [...el.misereCardsPanel.querySelectorAll("[data-misere-card].active")]
    .map((button) => button.dataset.misereCard);
}

function updateMisereCardsCounter() {
  if (!el.misereCardsCounter) return;
  const count = selectedMisereCards().length;
  const selectionLocked = count >= 10;
  el.misereCardsPanel?.querySelectorAll("[data-misere-card]").forEach((button) => {
    const unavailable = selectionLocked && !button.classList.contains("active");
    button.setAttribute("aria-disabled", String(unavailable));
  });
  el.misereCardsPanel?.classList.toggle("selection-complete", count === 10);
  el.misereCardsCounter.textContent = count === 0
    ? "0 из 10 · можно пропустить"
    : `${count} из 10`;
  el.misereCardsCounter.classList.toggle("is-complete", count === 10);
}

function renderMisereReviewCards() {
  if (!el.misereReviewCards) return;
  const cards = selectedMisereCards();
  const marked = new Set([...el.misereReviewCards.querySelectorAll("[data-misere-review-card].crossed")]
    .map((button) => button.dataset.misereReviewCard));
  const selected = new Set(cards);
  const suits = ["♠", "♣", "♦", "♥"];
  const ranks = ["A", "K", "Q", "J", "10", "9", "8", "7"];
  el.misereReviewCards.innerHTML = suits.map((symbol) => {
    const buttons = ranks.map((rank) => {
      const card = `${symbol} ${rank}`;
      const enabled = selected.has(card);
      const classes = [
        enabled ? "active" : "is-disabled",
        marked.has(card) ? "crossed" : "",
      ].filter(Boolean).join(" ");
      const suit = CLASSIC_CARD_SUITS[symbol] || CLASSIC_CARD_SUITS["♠"];
      return `<button type="button" data-misere-review-card="${escapeHtml(card)}" data-suit="${suit.slug}" data-rank="${escapeHtml(rank)}" aria-label="${escapeHtml(rank)} ${escapeHtml(suit.name)}" aria-pressed="${marked.has(card)}" class="classic-playing-card classic-playing-card-${suit.slug} ${classes}" ${enabled ? "" : "disabled"}>${classicCardMarkup(card)}</button>`;
    }).join("");
    return buttons;
  }).join("");
  el.misereReviewPanel?.classList.toggle("cards-not-specified", cards.length === 0);
  el.misereReviewPanel?.setAttribute("data-empty-hint", cards.length === 0 ? "Карты игрока не указаны" : "");
  if (el.misereReviewHint) el.misereReviewHint.hidden = cards.length !== 0;
}

function updateManualTargetState() {
  if (!el.manualTarget || !el.manualArea) return;
  const enabled = el.manualArea.value === "Висты";
  el.manualTarget.disabled = !enabled;
  el.manualTarget.closest("label")?.classList.toggle("disabled-field", !enabled);
}

function selectedMisereCardsText() {
  const cardsBySuit = new Map();
  selectedMisereCards().forEach((card) => {
    const [suit, rank] = card.split(" ");
    if (!cardsBySuit.has(suit)) cardsBySuit.set(suit, []);
    cardsBySuit.get(suit).push(rank);
  });
  return [...cardsBySuit.entries()]
    .map(([suit, ranks]) => `${suit} ${ranks.join(" ")}`)
    .join(", ");
}

function markedMisereCardsText() {
  const selected = new Set(selectedMisereCards());
  const cards = [...el.misereReviewCards.querySelectorAll("[data-misere-review-card].crossed")]
    .map((button) => button.dataset.misereReviewCard)
    .filter((card) => selected.has(card));
  return cards.join(", ");
}

el.roundRows.addEventListener("click", (event) => {
  const underThreeButton = event.target.closest("[data-under-three]");
  if (underThreeButton) {
    const index = Number(underThreeButton.dataset.underThree);
    const contract = clampNumber(el.contract.value, 6, 10, 6);
    setTrickValue(index, Math.max(0, contract - 3), true);
    return;
  }

  const roleButton = event.target.closest("[data-role-button]");
  if (roleButton && !roleButton.disabled) {
    const index = Number(roleButton.dataset.roleButton);
    const input = document.querySelector(`[data-role="${index}"]`);
    const group = document.querySelector(`[data-role-buttons="${index}"]`);
    input.value = roleButton.dataset.role;
    group.querySelectorAll("button").forEach((button) => button.classList.toggle("active", button === roleButton));
    syncExclusiveWhistRoles(index, input.value);
    updateRoleSideEffects(index, input.value);
    applyDefaultWhistTricks();
    syncTrickPickerStates();
    updateTrickValidation();
    return;
  }

  const button = event.target.closest("[data-trick-button]");
  if (!button || button.disabled) return;
  setTrickValue(Number(button.dataset.trickButton), Number(button.dataset.value), true);
});

el.roundRows.addEventListener("change", (event) => {
  const role = event.target.closest("[data-role]");
  if (!role) return;
  const index = Number(role.dataset.role);
  updateRoleSideEffects(index, role.value);
  syncTrickPickerStates();
});

function setDefenderRole(index, role) {
  const input = document.querySelector(`[data-role="${index}"]`);
  const group = document.querySelector(`[data-role-buttons="${index}"]`);
  if (!input || !group || !group.querySelector(`[data-role="${role}"]`)) return;
  input.value = role;
  group.querySelectorAll("button").forEach((button) => {
    button.classList.toggle("active", button.dataset.role === role);
  });
  updateRoleSideEffects(index, role);
}

function syncExclusiveWhistRoles(changedIndex, role) {
  if (el.gameType.value !== "Взятки") return;
  const declarer = Number(el.declarer.value || 0);
  getRoles().forEach((otherRole, index) => {
    if (index === declarer || index === changedIndex || otherRole === "Отдыхает") return;
    if (role === "Полвиста" || (role === "Вист" && otherRole === "Полвиста")) {
      setDefenderRole(index, "Пас");
    }
  });
}

el.declarer.addEventListener("change", renderRoundRows);

function updateRoleSideEffects(index, role) {
  const restingPicker = restingTricksAllowed(role);
  const disabled = role === "Отдыхает" && !restingPicker;
  const picker = document.querySelector(`[data-picker="${index}"]`);
  if (picker) {
    const input = picker.querySelector(`[data-tricks="${index}"]`);
    picker.classList.toggle("resting-tricks", restingPicker);
    picker.querySelectorAll("button").forEach((button) => button.remove());
    picker.insertAdjacentHTML("afterbegin", trickButtonsMarkup(index, restingPicker ? 2 : 10, disabled));
    if (input) input.value = "0";
  }
  if (disabled) setTrickValue(index, 0, false);
  else updateTrickValidation();
}

function isPassOnlyContract(roles = getRoles()) {
  if (el.gameType.value !== "Взятки") return false;
  const declarer = Number(el.declarer.value || 0);
  const defenders = roles
    .map((role, index) => index === declarer || role === "Отдыхает" ? "" : role)
    .filter(Boolean);
  return defenders.length > 0 && defenders.every((role) => role === "Пас");
}

function isHalfWhistContract(roles = getRoles()) {
  return el.gameType.value === "Взятки" && roles.includes("Полвиста");
}

function syncTrickPickerStates() {
  if (el.gameType.value === "Ручной ввод") return;
  const roles = getRoles();
  const declarer = Number(el.declarer.value || 0);
  const passOnly = isPassOnlyContract(roles);
  const halfWhist = isHalfWhistContract(roles);
  roles.forEach((role, index) => {
    const picker = document.querySelector(`[data-picker="${index}"]`);
    if (!picker) return;
    const restingDisabled = role === "Отдыхает" && !restingTricksAllowed(role);
    const passOnlyDisabled = passOnly && index !== declarer && role === "Пас";
    // Полвист отменяет розыгрыш обычных десяти взяток, но в игре
    // вчетвером у отдыхающего остаётся отдельная запись за две карты
    // прикупа, если она включена конвенцией.
    const halfWhistDisabled = halfWhist && role !== "Отдыхает";
    const disabled = restingDisabled || passOnlyDisabled || halfWhistDisabled;
    picker.classList.toggle("tricks-skipped", passOnlyDisabled || halfWhistDisabled);
    picker.querySelectorAll("button").forEach((button) => {
      button.disabled = disabled;
    });
    if (disabled) setTrickValueSilently(index, 0);
  });
}

function addRecord() {
  if (isGameReadOnly() || calculateTotals().every((total) => total.closed)) return;
  try {
    showMessage("");
    showRecordValidation("");
    const before = cloneState();
    const beforeTotals = calculateTotals();
    lastRecordOutcome = null;
    if (el.gameType.value === "Ручной ввод") addManual();
    else if (el.gameType.value === "Распасы") addRaspass();
    else if (el.gameType.value === "Мизер") addMisere();
    else addContract();
    redistributePoolOverflow();
    updateRaspassProgression(lastRecordOutcome);
    const afterTotals = calculateTotals();
    state.lastScoreDelta = scoreDelta(beforeTotals, afterTotals);
    state.lastChanged = buildLastChanged(before, state);
    appendLastHistoryDetails(before, state, state.lastScoreDelta);
    pushScoreSnapshot();
    markScoresStale();
    undoStack.push(before);
    redoStack = [];
    closeRecordWizard();
    refresh();
    const eventType = lastRecordOutcome?.type === "manual" ? "manual-adjustment" : "record-added";
    state.scoringRecordCount = Math.max(0, Number(state.scoringRecordCount || 0)) + 1;
    saveAutosavedGame({ type: eventType, payload: firestoreSafeValue(lastRecordOutcome || {}) });
  } catch (error) {
    showRecordValidation(error.message);
  }
}

function addContract() {
  const declarer = Number(el.declarer.value);
  const contract = Number(el.contract.value);
  const minimumContract = minimumContractForRaspassExit();
  if (contract < minimumContract) throw new Error(`После распасов доступна игра не ниже ${minimumContract}.`);
  const value = gameValue(contract);
  const tricks = getTricks();
  validateTrickSum(true);

  const roles = getRoles();
  const declarerTricks = isHalfWhistContract(roles) ? contract : tricks[declarer];
  const activeDefenders = [];
  const whisters = [];
  roles.forEach((role, index) => {
    if (index === declarer) return;
    if (role !== "Отдыхает") activeDefenders.push(index);
    if (role === "Вист") whisters.push(index);
  });

  if (declarerTricks >= contract) {
    applySuccessfulGameWrite(declarer, value);
    activeDefenders.forEach((index) => {
      if (roles[index] === "Вист") state.whists[index][declarer] += tricks[index] * whistPerTrick(contract);
      if (roles[index] === "Полвиста") state.whists[index][declarer] += ((10 - contract) * whistPerTrick(contract)) / 2;
    });
    applyRestingTalonWhists(declarer, contract, roles, tricks);

    applyWhistShortfallPenalty(contract, roles, whisters, tricks);
    pushHistory(`${contract} взяток: ${state.players[declarer]} сыграл.`);
    lastRecordOutcome = { type: "contract", contract, declarer, success: true, roles, tricks };
  } else {
    const under = contract - declarerTricks;
    state.mountain[declarer] += gamePenalty(contract) * under;
    const awards = defenderRemizWhistAwards(contract, under, roles, activeDefenders, whisters, tricks);
    awards.forEach((amount, index) => {
      if (amount) state.whists[index][declarer] += amount;
    });
    applyRestingTalonWhists(declarer, contract, roles, tricks);
    pushHistory(`${contract} взяток: ${state.players[declarer]} ремиз ${under}.`);
    lastRecordOutcome = { type: "contract", contract, declarer, success: false, roles, tricks };
  }
}

function applySuccessfulGameWrite(player, value) {
  if (currentConvention().gameWinWriteMode !== "mountain-first") {
    state.pool[player] += value;
    return;
  }
  const mountain = Math.max(0, Number(state.mountain[player] || 0));
  const writeOff = Math.min(mountain, value);
  if (writeOff > 0) state.mountain[player] = mountain - writeOff;
  const poolRemainder = value - writeOff;
  if (poolRemainder > 0) state.pool[player] += poolRemainder;
}

function applyRestingTalonWhists(declarer, contract, roles, tricks) {
  if (currentConvention().restingTalonPool !== "yes" || state.players.length < 4) return;
  roles.forEach((role, index) => {
    if (role !== "Отдыхает" || index === declarer) return;
    const talonTricks = clampNumber(tricks[index], 0, 2, 0);
    if (talonTricks) state.whists[index][declarer] += talonTricks * whistPerTrick(contract);
  });
}

function defenderRemizWhistAwards(contract, under, roles, activeDefenders, whisters, tricks) {
  const awards = state.players.map(() => 0);
  const perTrick = whistPerTrick(contract);
  activeDefenders.forEach((index) => {
    awards[index] += under * perTrick;
    if (roles[index] === "Вист") awards[index] += tricks[index] * perTrick;
  });

  const passers = activeDefenders.filter((index) => roles[index] === "Пас");
  if (currentConvention().declarerRemizWhistMode === "gentleman" && whisters.length === 1 && passers.length === 1) {
    const whister = whisters[0];
    const passer = passers[0];
    const shared = (awards[whister] + awards[passer]) / 2;
    awards[whister] = shared;
    awards[passer] = shared;
  }

  return awards;
}

function addMisere() {
  const declarer = Number(el.declarer.value);
  const tricks = getTricks();
  const cardsText = selectedMisereCardsText();
  const markedCards = markedMisereCardsText();
  const cardsSuffix = cardsText
    ? ` Карты: ${cardsText}.${markedCards ? ` Отмечены: ${markedCards}.` : ""}`
    : "";
  validateTrickSum(true);
  if (tricks[declarer] === 0) {
    applySuccessfulGameWrite(declarer, 10);
    pushHistory(`Мизер: ${state.players[declarer]} сыграл.${cardsSuffix}`);
    lastRecordOutcome = { type: "misere", declarer, success: true, roles: getRoles(), tricks };
  } else {
    state.mountain[declarer] += gamePenalty(10) * tricks[declarer];
    pushHistory(`Мизер: ${state.players[declarer]} взял ${tricks[declarer]}.${cardsSuffix}`);
    lastRecordOutcome = { type: "misere", declarer, success: false, roles: getRoles(), tricks };
  }
}

function addRaspass() {
  const tricks = getTricks();
  const roles = getRoles();
  const active = roles.map((role, index) => role !== "Отдыхает" ? index : -1).filter((index) => index >= 0);
  if (active.length < 3) throw new Error("На распасах должно быть минимум 3 активных игрока.");
  validateTrickSum(true);
  const contract = raspassContract();
  const price = raspassPrice();
  if (currentConvention().raspassScoringMode === "rostov-whist") {
    applyRostovRaspassWhists(active, tricks, price);
  } else {
    active.forEach((index) => state.mountain[index] += tricks[index] * price);
  }
  applyRaspassZeroTricksPool(active, tricks);
  applyRestingRaspassMountain(roles, tricks, price);
  pushHistory(`Распасы ${format(contract)}.`);
  lastRecordOutcome = { type: "raspass", success: false, roles, tricks };
}

function applyRostovRaspassWhists(active, tricks, price) {
  const minTricks = Math.min(...active.map((index) => Number(tricks[index] || 0)));
  const winners = active.filter((index) => Number(tricks[index] || 0) === minTricks);
  winners.forEach((winner) => {
    active.forEach((opponent) => {
      if (opponent === winner) return;
      const diff = Number(tricks[opponent] || 0) - minTricks;
      if (diff > 0) state.whists[winner][opponent] += diff * price;
    });
  });
}

function applyRaspassZeroTricksPool(active, tricks) {
  const value = clampNumber(Math.trunc(Number(currentConvention().raspassZeroTricksPoolPoints)), 0, 100, 0);
  if (!value) return;
  active.forEach((index) => {
    if (Number(tricks[index] || 0) === 0) state.pool[index] += value;
  });
}

function applyRestingRaspassMountain(roles, tricks, price) {
  const convention = currentConvention();
  if (convention.raspassTalonMode === "closed" || convention.restingRaspassMountain !== "yes" || state.players.length < 4) return;
  roles.forEach((role, index) => {
    if (role !== "Отдыхает") return;
    const talonTricks = clampNumber(tricks[index], 0, 2, 0);
    if (talonTricks) state.mountain[index] += talonTricks * price;
  });
}

function addManual() {
  const player = Number(el.manualPlayer.value);
  const target = Number(el.manualTarget.value);
  const amount = Number(el.manualAmount.value || 0);
  const area = el.manualArea.value;
  if (area === "Гора") state.mountain[player] += amount;
  else if (area === "Пуля") state.pool[player] += amount;
  else {
    if (player === target) throw new Error("Висты пишутся на другого игрока.");
    state.whists[player][target] += amount;
  }
  const note = el.manualNote.value.trim();
  pushHistory(`Ручной ввод: ${state.players[player]} ${signed(amount)} ${area.toLowerCase()}${area === "Висты" ? ` на ${state.players[target]}` : ""}${note ? ` (${note})` : ""}`);
  lastRecordOutcome = { type: "manual", success: false };
  el.manualAmount.value = "0";
  el.manualNote.value = "";
}

function redistributePoolOverflow() {
  if (state.poolClosingMode !== "each") return;
  let guard = state.players.length * 2;
  while (guard > 0) {
    guard -= 1;
    const source = state.pool.findIndex((value) => Number(value || 0) > state.poolTarget);
    if (source < 0) return;
    let excess = Number(state.pool[source] || 0) - state.poolTarget;
    state.pool[source] = state.poolTarget;

    while (excess > 0) {
      const recipient = overflowRecipient(source);
      if (recipient < 0) break;
      const recipientRoom = Math.max(0, state.poolTarget - Number(state.pool[recipient] || 0));
      const help = Math.min(excess, recipientRoom);
      if (help <= 0) break;
      state.pool[recipient] += help;
      state.whists[source][recipient] += help * 10;
      excess -= help;
    }

    if (excess > 0) {
      state.mountain[source] = Number(state.mountain[source] || 0) - excess;
    }
  }
}

function overflowRecipient(source) {
  const candidates = state.players
    .map((_, index) => index)
    .filter((index) => index !== source && Number(state.pool[index] || 0) < state.poolTarget);
  if (!candidates.length) return -1;
  const maxPool = Math.max(...candidates.map((index) => Number(state.pool[index] || 0)));
  return candidates
    .filter((index) => Number(state.pool[index] || 0) === maxPool)
    .sort((a, b) => clockwiseDistance(source, a) - clockwiseDistance(source, b))[0];
}

function clockwiseDistance(from, to) {
  return (to - from + state.players.length) % state.players.length || state.players.length;
}

function requiredWhistTricks(contract) {
  const convention = currentConvention();
  if (contract === 6) return clampNumber(convention.minWhist6, 1, 4, 4);
  if (contract === 7) return clampNumber(convention.minWhist7, 1, 3, 2);
  if (contract === 8) return clampNumber(convention.minWhist8, 1, 2, 1);
  if (contract === 9) return clampNumber(convention.minWhist9, 0, 1, 1);
  if (contract === 10) return clampNumber(convention.minWhist10, 0, 1, 0);
  return 0;
}

function applyWhistShortfallPenalty(contract, roles, whisters, tricks) {
  const required = requiredWhistTricks(contract);
  if (!required || whisters.length === 0) return { penalized: [], shortfall: 0 };
  const mode = currentConvention().whistRequirementMode || "together";
  if (mode === "each") {
    const individualRequired = whisters.length > 1 ? Math.ceil(required / whisters.length) : required;
    const penalized = whisters.filter((index) => tricks[index] < individualRequired);
    penalized.forEach((index) => {
      state.mountain[index] += (individualRequired - tricks[index]) * whistPenalty(contract);
    });
    return { penalized, shortfall: sum(penalized.map((index) => individualRequired - tricks[index])) };
  }

  const whistTricks = sum(whisters.map((index) => tricks[index]));
  if (whistTricks >= required) return { penalized: [], shortfall: 0 };
  const shortfall = required - whistTricks;
  if (currentConvention().whistShortfallDistribution === "whisters") {
    return applyWhisterShortfallByDeficit(contract, whisters, tricks, required, shortfall);
  }
  const penalized = whistPenaltyPlayers(roles, whisters);
  const penalty = penalized.length ? (shortfall * whistPenalty(contract)) / penalized.length : 0;
  penalized.forEach((index) => state.mountain[index] += penalty);
  return { penalized, shortfall };
}

function applyWhisterShortfallByDeficit(contract, whisters, tricks, required, shortfall) {
  const expected = required / whisters.length;
  const deficits = whisters.map((index) => ({
    index,
    deficit: Math.max(0, expected - Number(tricks[index] || 0)),
  })).filter((item) => item.deficit > 0);
  const totalDeficit = sum(deficits.map((item) => item.deficit));
  if (!totalDeficit) return { penalized: [], shortfall };

  const totalPenalty = shortfall * whistPenalty(contract);
  deficits.forEach(({ index, deficit }) => {
    state.mountain[index] += totalPenalty * (deficit / totalDeficit);
  });
  return { penalized: deficits.map((item) => item.index), shortfall };
}

function whistPenaltyPlayers(roles, whisters) {
  const distribution = currentConvention().whistShortfallDistribution;
  const passers = roles
    .map((role, index) => role === "Пас" ? index : -1)
    .filter((index) => index >= 0);
  if (distribution === "passers" && passers.length) return passers;
  if (distribution === "whisters-passers") return [...whisters, ...passers];
  return whisters;
}

function raspassPrice() {
  return gameValue(raspassContract());
}

function raspassContract() {
  return progressionValueAt(currentConvention().raspassProgression, state.raspassLevel || 0);
}

function progressionPattern(value) {
  const patterns = {
    "6": { values: [6], repeatFrom: 0 },
    "7": { values: [7], repeatFrom: 0 },
    "6-7": { values: [6, 7], repeatFrom: 1 },
    "6-7-8": { values: [6, 7, 8], repeatFrom: 2 },
    "cycle-6-7-8": { values: [6, 7, 8], repeatFrom: 0 },
    "6-7-7-8": { values: [6, 7, 7, 8], repeatFrom: 3 },
    "6-7-8-9": { values: [6, 7, 8, 9], repeatFrom: 3 },
  };
  return patterns[value] || patterns["6"];
}

function progressionValueAt(value, index) {
  const { values, repeatFrom } = progressionPattern(value);
  const safeIndex = Math.max(0, Math.floor(Number(index) || 0));
  if (safeIndex < values.length) return values[safeIndex];
  const repeatLength = values.length - repeatFrom;
  return values[repeatFrom + ((safeIndex - repeatFrom) % repeatLength)];
}

function progressionNotation(value) {
  const { values, repeatFrom } = progressionPattern(value);
  const prefix = values.slice(0, repeatFrom).join(", ");
  const repeated = values.slice(repeatFrom).join(", ");
  return prefix ? `${prefix}, (${repeated})` : `(${repeated})`;
}

function minimumContractForRaspassExit() {
  if ((state.raspassLevel || 0) <= 0) return 6;
  return progressionValueAt(currentConvention().raspassExitProgression, (state.raspassLevel || 0) - 1);
}

function updateRaspassProgression(outcome) {
  if (!outcome || outcome.type === "manual") return;
  if (outcome.type === "raspass") {
    advanceRaspassLevel();
    return;
  }
  if ((state.raspassLevel || 0) > 0 && raspassExitSatisfied(outcome)) {
    state.raspassLevel = 0;
  }
}

function advanceRaspassLevel() {
  state.raspassLevel = Math.max(0, Math.floor(Number(state.raspassLevel) || 0)) + 1;
}

function raspassExitSatisfied(outcome) {
  const convention = currentConvention();
  if (outcome.type === "misere") return Boolean(convention.misereExitsRaspass && outcome.success);
  if (outcome.type !== "contract" || !outcome.success) return false;
  if (outcome.contract < minimumContractForRaspassExit()) return false;
  const whisters = outcome.roles
    .map((role, index) => role === "Вист" ? index : -1)
    .filter((index) => index >= 0);
  const noPenalty = whistShortfallAmount(outcome.contract, whisters, outcome.tricks, convention.whistRequirementMode) === 0;
  if (convention.raspassExitCondition === "one-whister-no-penalty") return whisters.length >= 1 && noPenalty;
  if (convention.raspassExitCondition === "both-whist-together") return whisters.length >= 2 && noPenalty;
  if (convention.raspassExitCondition === "both-whist-each") return whisters.length >= 2 && whistShortfallAmount(outcome.contract, whisters, outcome.tricks, "each") === 0;
  if (convention.raspassExitCondition === "half-whist") return outcome.roles.includes("Полвиста");
  return true;
}

function whistShortfallAmount(contract, whisters, tricks, mode) {
  const required = requiredWhistTricks(contract);
  if (!required || whisters.length === 0) return 0;
  if (mode === "each") {
    const individualRequired = whisters.length > 1 ? Math.ceil(required / whisters.length) : required;
    return sum(whisters.map((index) => Math.max(0, individualRequired - tricks[index])));
  }
  return Math.max(0, required - sum(whisters.map((index) => tricks[index])));
}

// Dashboard rendering
function refresh() {
  applyTheme();
  renderConventionPanel();
  const actualTotals = calculateTotals();
  const totals = displayTotals(actualTotals);
  const closed = totals.filter((total) => total.closed).length;
  const actualClosed = actualTotals.filter((total) => total.closed).length;
  const fullyClosed = closed === state.players.length;
  const actuallyFullyClosed = actualClosed === state.players.length;
  const closedPool = displayedClosedPool(totals);
  const totalPoolTarget = fullPoolTarget();
  const poolProgress = totalPoolTarget ? Math.min(100, Math.round((closedPool / totalPoolTarget) * 100)) : 0;
  const closedBadgeParts = state.poolClosingMode === "total"
    ? [`Общая пуля ${format(closedPool)} / ${format(totalPoolTarget)}`, `${poolProgress}%`]
    : [`${closed} из ${state.players.length} закрыли`, `Пуля ${format(closedPool)} / ${format(totalPoolTarget)}`, `${poolProgress}%`];
  el.closedBadge.replaceChildren(...closedBadgeParts.map((part) => {
    const span = document.createElement("span");
    span.textContent = part;
    return span;
  }));
  if (el.tableSettingsPreviewBadge) el.tableSettingsPreviewBadge.innerHTML = el.closedBadge.innerHTML;
  const caption = `Пуля: ${state.convention} / ${state.players.length} игрока`;
  el.statusTitle.textContent = isGameReadOnly() ? "Партия завершена" : (fullyClosed ? "Пуля закрыта" : `Игра до ${format(state.poolTarget)}`);
  el.gameCaption.textContent = caption;
  el.gameCaption.hidden = false;
  renderPoolSheet(totals);
  renderPoolSheet(totals, el.tableSettingsPreviewSheet);
  renderScoreTable(totals);
  renderPossibleGames();
  renderHistory();
  updateHistoryButtons();
  updateGameControls();
  updateScoreCalculationControls(actualTotals);
  updateAddPoolControls(actualTotals);
  renderSidebarGames();
  if (actuallyFullyClosed && !wasFullyClosed) {
    launchCelebration();
    notify({ type: "success", id: "pool-closed", message: "Пуля закрыта. Можно добавить следующую пулю." });
  }
  wasFullyClosed = actuallyFullyClosed;
}

function renderPossibleGames() {
  if (!el.possibleGamesCard || !el.possibleGamesList) return;
  if (!gameStarted()) {
    el.possibleGamesCard.hidden = true;
    el.possibleGamesList.replaceChildren();
    return;
  }

  el.possibleGamesCard.hidden = false;
  el.possibleGamesList.replaceChildren(...buildPossibleGames().map(createPossibleGameCard));
}

function buildPossibleGames() {
  const convention = currentConvention();
  const raspassExitIsActive = (state.raspassLevel || 0) > 0;
  const raspassProgression = progressionNotation(convention.raspassProgression);
  const exitProgression = progressionNotation(convention.raspassExitProgression);
  const availableContractMin = raspassExitIsActive ? minimumContractForRaspassExit() : 6;
  const cards = [
    {
      type: "Взятки",
      mark: "♠",
      title: "Игра",
      detail: `Контракты ${format(availableContractMin)}-10`,
      chips: [
        convention.underThreeLoss ? "уход без трёх" : "без ухода без трёх",
      ],
      sections: [
        {
          title: "Висты",
          chips: [
            state.players.length === 3 ? "вист / пас" : "вист / пас / полвиста",
            declarerRemizWhistLabel(convention),
            whistMinimumHint(availableContractMin),
            whistResponsibilityLabel(convention),
            whistRequirementHint(convention),
          ],
        },
      ],
    },
    {
      type: "Распасы",
      mark: "♦",
      title: "Распасы",
      detail: `Сейчас ${format(raspassContract())}`,
      chips: [
        `стоимость: ${raspassProgression}`,
        raspassScoringLabel(convention),
        convention.raspassZeroTricksPoolPoints > 0
          ? `0 взяток: +${format(convention.raspassZeroTricksPoolPoints)} в пулю`
          : "без записи за 0 взяток",
        `выход: ${exitProgression}`,
        raspassExitIsActive ? `контракт от ${format(availableContractMin)}` : "",
        raspassExitIsActive ? raspassExitConditionLabel(convention) : "",
      ],
    },
    {
      type: "Мизер",
      mark: "♣",
      title: "Мизер",
      detail: "Не взять ни одной",
      chips: [
        raspassExitIsActive ? (convention.misereExitsRaspass ? "выводит из распасов" : "не сбрасывает распасы") : "",
        "можно отметить карты",
      ],
    },
  ];

  return cards;
}

function whistMinimumHint(contract) {
  const required = requiredWhistTricks(contract);
  if (!required) return "без обязательного минимума";
  return `минимум ${format(required)} вз. на ${format(contract)}`;
}

function declarerRemizWhistLabel(convention) {
  return convention.declarerRemizWhistMode === "greedy" ? "жлобский" : "джентльменский";
}

function whistResponsibilityLabel(convention) {
  return convention.whistResponsibility === "full" ? "ответственный вист" : "полуответственный вист";
}

function whistRequirementHint(convention) {
  return convention.whistRequirementMode === "each" ? "минимум каждому" : "минимум на двоих";
}

function raspassExitConditionLabel(convention) {
  if (convention.raspassExitCondition === "one-whister-no-penalty") return "выход: вист без штрафа";
  if (convention.raspassExitCondition === "both-whist-together") return "выход: оба вистуют без штрафа";
  if (convention.raspassExitCondition === "both-whist-each") return "выход: каждый вист без штрафа";
  if (convention.raspassExitCondition === "half-whist") return "выход: полвиста";
  return "выход: сыгранная игра";
}

function raspassScoringLabel(convention) {
  if (convention.raspassScoringMode === "rostov-whist") return "Ростов: висты минимуму";
  return "запись в гору";
}

function createPossibleGameCard(card) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "possible-game-card";
  button.dataset.recordType = card.type;
  button.dataset.mark = card.mark;
  button.disabled = isGameReadOnly() || calculateTotals().every((total) => total.closed);

  const title = document.createElement("strong");
  title.textContent = card.title;

  const detail = document.createElement("span");
  detail.className = "possible-game-detail";
  detail.textContent = card.detail;

  const chips = document.createElement("span");
  chips.className = "possible-game-chips";
  card.chips.filter(Boolean).forEach((chipText) => {
    const chip = document.createElement("span");
    chip.textContent = chipText;
    chips.appendChild(chip);
  });

  button.append(title, detail, chips);
  (card.sections || []).forEach((section) => {
    const sectionNode = document.createElement("span");
    sectionNode.className = "possible-game-section";
    const sectionTitle = document.createElement("span");
    sectionTitle.className = "possible-game-section-title";
    sectionTitle.textContent = section.title;
    const sectionChips = document.createElement("span");
    sectionChips.className = "possible-game-chips";
    section.chips.filter(Boolean).forEach((chipText) => {
      const chip = document.createElement("span");
      chip.textContent = chipText;
      sectionChips.appendChild(chip);
    });
    sectionNode.append(sectionTitle, sectionChips);
    button.appendChild(sectionNode);
  });
  return button;
}

function displayTotals(actualTotals) {
  if (scoresVisible()) return actualTotals;
  return actualTotals.map((total) => ({
    ...total,
    pool: 0,
    mountain: 0,
    written: 0,
    against: 0,
    net: 0,
    closed: false,
  }));
}

function fullPoolTarget() {
  return state.poolClosingMode === "total"
    ? state.poolTarget
    : state.poolTarget * state.players.length;
}

function displayedClosedPool(totals) {
  const value = state.poolClosingMode === "total"
    ? sum(totals.map((total) => total.pool))
    : sum(totals.map((total) => Math.min(total.pool, state.poolTarget)));
  return Math.min(value, fullPoolTarget());
}

function scoresVisible() {
  return gameStarted() && (state.scoreCountingMode !== "manual" || state.scoresCalculated);
}

function markScoresStale() {
  if (state.scoreCountingMode === "manual") state.scoresCalculated = false;
}

function updateScoreCalculationControls(actualTotals) {
  const visible = gameStarted() && state.scoreCountingMode === "manual";
  el.calculateScoresButton.hidden = !visible;
  if (!visible) closeScoreConfirmation();
  el.calculateScoresButton.disabled = !gameStarted();
  el.calculateScoresButton.textContent = "Посчитать очки";
  el.calculateScoresButton.dataset.complete = actualTotals.every((total) => total.closed) ? "true" : "false";
}

function updateAddPoolControls(actualTotals) {
  const fullyClosed = gameStarted() && actualTotals.every((total) => total.closed);
  const visible = fullyClosed && !isGameReadOnly();
  el.addPoolButton.hidden = !visible;
  if (el.finishGameButton) {
    el.finishGameButton.hidden = !gameStarted() || isGameReadOnly();
    const label = el.finishGameButton.querySelector("span:last-child");
    if (label) label.textContent = fullyClosed ? "Завершить партию" : "Завершить досрочно";
  }
  if (el.gameSeatsButton) el.gameSeatsButton.hidden = !gameStarted() || isGameReadOnly() || state.creatorParticipantId !== localParticipantId();
  if (!visible) closeAddPoolModal();
}

function openAddPoolModal() {
  if (isGameReadOnly()) return;
  const fallback = state.initialPoolTarget && state.initialPoolTarget < state.poolTarget
    ? state.poolTarget + state.initialPoolTarget
    : state.poolTarget * 2;
  el.addPoolHint.textContent = `Текущий размер: ${format(state.poolTarget)}`;
  el.newPoolTarget.min = String(state.poolTarget + 1);
  el.newPoolTarget.value = String(Math.max(state.poolTarget + 1, fallback));
  setOverlayOpen(el.addPoolModal, true, el.newPoolTarget);
}

function closeAddPoolModal() {
  setOverlayOpen(el.addPoolModal, false);
}

function addPoolTarget() {
  if (isGameReadOnly()) return;
  const nextTarget = clampNumber(el.newPoolTarget.value, state.poolTarget + 1, 10000, state.poolTarget + Number(state.initialPoolTarget || state.poolTarget));
  if (nextTarget <= state.poolTarget) {
    showMessage("Новый размер пули должен быть больше текущего.");
    return;
  }
  undoStack.push(cloneState());
  redoStack = [];
  state.poolTarget = nextTarget;
  if (!state.initialPoolTarget) state.initialPoolTarget = nextTarget;
  wasFullyClosed = false;
  state.lastChanged = null;
  pushHistory(`Добавлена пуля: до ${format(nextTarget)}`);
  closeAddPoolModal();
  refresh();
  saveAutosavedGame({ type: "pool-extended", payload: { poolTarget: nextTarget } });
}

async function finishCurrentGame() {
  if (!gameStarted() || isGameReadOnly()) return;
  const naturallyCompleted = calculateTotals().every((total) => total.closed);
  const confirmed = await requestAppConfirmation({
    title: naturallyCompleted ? "Завершить партию?" : "Завершить досрочно?",
    message: "После завершения нельзя будет добавлять записи, менять конвенцию или продолжать пулю. Это действие необратимо.",
    confirmLabel: "Завершить",
  });
  if (!confirmed) return;
  state.lifecycleStatus = "completed";
  state.completedAt = Date.now();
  pushHistory(naturallyCompleted ? "Партия завершена" : "Партия завершена досрочно");
  refresh();
  saveAutosavedGame({ type: naturallyCompleted ? "game-finalized" : "game-finished-early", payload: { completedAt: state.completedAt } });
  await persistCurrentGameBeforeSwitch();
  await reconcileCompletedResult(!naturallyCompleted);
  await refreshAccountGames();
  if (isDurableAccount(currentAuthUser)) await loadCompletedResults();
  notify({ type: "info", id: `game-completed:${state.gameId}`, message: "Партия завершена и доступна только для просмотра." });
}

function requestScoreCalculation() {
  const actualTotals = calculateTotals();
  if (actualTotals.every((total) => total.closed)) {
    applyScoreCalculation();
    return;
  }
  openScoreConfirmation();
}

function openScoreConfirmation() {
  setOverlayOpen(el.scoreConfirmModal, true);
}

function closeScoreConfirmation() {
  setOverlayOpen(el.scoreConfirmModal, false);
}

function confirmScoreCalculation() {
  closeScoreConfirmation();
  applyScoreCalculation();
}

function applyScoreCalculation() {
  state.scoresCalculated = true;
  refresh();
  saveAutosavedGame();
}

function gameStarted() {
  return document.body.classList.contains("game-started");
}

function isGameReadOnly() {
  return state.lifecycleStatus === "completed";
}

function updateGameControls() {
  const disabled = !gameStarted();
  const readOnly = isGameReadOnly();
  const closedAwaitingDecision = !readOnly && gameStarted() && calculateTotals().every((total) => total.closed);
  el.openRecordButton.disabled = disabled;
  el.openRecordButton.disabled = disabled || readOnly || closedAwaitingDecision;
  el.resetButton.disabled = disabled || readOnly;
  el.reportButton.disabled = disabled;
  el.floatingRecordButton.disabled = disabled || readOnly || closedAwaitingDecision;
  if (el.gameConventionButton) el.gameConventionButton.disabled = disabled || readOnly || closedAwaitingDecision;
  if (el.gameUndoButton) el.gameUndoButton.disabled = disabled || readOnly || undoStack.length === 0;
  if (el.gameRedoButton) el.gameRedoButton.disabled = disabled || readOnly || redoStack.length === 0;
  if (el.gameResetButton) el.gameResetButton.disabled = disabled || readOnly;
  if (el.floatingShareButton) {
    el.floatingShareButton.disabled = disabled;
    el.floatingShareButton.hidden = disabled;
    if (disabled) hideShareQrPopover();
  }
  if (el.gameLoadInput) el.gameLoadInput.disabled = disabled || readOnly;
  el.gameLoadLabel?.classList.toggle("is-disabled", disabled || readOnly);
  el.saveButton.textContent = gameStarted() ? "Сохранить игру" : "Сохранить конвенцию";
  document.body.classList.toggle("game-completed", readOnly && gameStarted());
}

function calculateTotals() {
  const avgPool = average(state.pool);
  const avgMountain = average(state.mountain);
  const convention = currentConvention();
  const poolUnit = Number(convention.poolUnit || 0);
  const mountainUnit = Number(convention.mountainUnit ?? convention.poolUnit ?? 0);
  const totalPoolClosed = state.poolClosingMode === "total" && sum(state.pool) >= fullPoolTarget();
  return state.players.map((name, index) => {
    const written = sum(state.whists[index]);
    const against = sum(state.whists.map((row) => row[index]));
    const net = written - against + (avgMountain - state.mountain[index]) * mountainUnit + (state.pool[index] - avgPool) * poolUnit;
    return {
      index,
      name,
      pool: state.pool[index],
      mountain: state.mountain[index],
      written,
      against,
      net,
      closed: state.poolClosingMode === "total" ? totalPoolClosed : state.pool[index] >= state.poolTarget,
    };
  });
}

function scoreDelta(beforeTotals, afterTotals) {
  const beforeByIndex = new Map(beforeTotals.map((total) => [total.index, total]));
  return afterTotals.map((total) => total.net - Number(beforeByIndex.get(total.index)?.net || 0));
}

function scoreDeltaFor(total) {
  if (!scoresVisible() || state.history.length === 0) return null;
  return Number(state.lastScoreDelta?.[total.index] || 0);
}

function scoreText(total) {
  const delta = scoreDeltaFor(total);
  return delta === null ? formatSigned(total.net) : `${formatSigned(total.net)} (${formatSigned(delta)})`;
}

function scoreDeltaClass(delta) {
  return delta >= 0 ? "positive" : "negative";
}

function createScoreLog() {
  return {
    pool: state.players.map((_, index) => [Number(state.pool[index] || 0)]),
    mountain: state.players.map((_, index) => [Number(state.mountain[index] || 0)]),
    whists: state.players.map((_, i) => state.players.map((__, j) => [Number((state.whists[i] || [])[j] || 0)])),
  };
}

function ensureScoreLog() {
  if (!state.scoreLog) state.scoreLog = createScoreLog();
  state.scoreLog.pool = state.players.map((_, index) => {
    const values = Array.isArray(state.scoreLog.pool?.[index]) ? state.scoreLog.pool[index] : [];
    return values.length ? values : [Number(state.pool[index] || 0)];
  });
  state.scoreLog.mountain = state.players.map((_, index) => {
    const values = Array.isArray(state.scoreLog.mountain?.[index]) ? state.scoreLog.mountain[index] : [];
    return values.length ? values : [Number(state.mountain[index] || 0)];
  });
  state.scoreLog.whists = state.players.map((_, i) => state.players.map((__, j) => {
    const values = Array.isArray(state.scoreLog.whists?.[i]?.[j]) ? state.scoreLog.whists[i][j] : [];
    return values.length ? values : [Number((state.whists[i] || [])[j] || 0)];
  }));
}

function pushScoreSnapshot() {
  ensureScoreLog();
  state.players.forEach((_, index) => {
    appendChangedValue(state.scoreLog.pool[index], state.pool[index]);
    appendChangedValue(state.scoreLog.mountain[index], state.mountain[index]);
  });
  state.players.forEach((_, i) => {
    state.players.forEach((__, j) => appendChangedValue(state.scoreLog.whists[i][j], state.whists[i][j]));
  });
}

function appendChangedValue(values, value) {
  const next = Number(value || 0);
  if (Number(values[values.length - 1] || 0) !== next) values.push(next);
}

// SVG score-sheet rendering
function renderPoolSheet(totals, svg = el.poolSheet) {
  ensureScoreLog();
  if (!svg) return;
  const sheetLineColor = state.lineColor || defaultLineColor();
  svg.style.setProperty("--line", sheetLineColor);
  svg.style.setProperty("--soft-line", sheetLineColor);
  svg.innerHTML = "";
  const g = CLASSIC_LAYOUT;
  const center = { x: g.center, y: g.center };
  const corners = [
    { x: g.cornerMin, y: g.cornerMin },
    { x: g.cornerMax, y: g.cornerMin },
    { x: g.cornerMax, y: g.cornerMax },
    { x: g.cornerMin, y: g.cornerMax },
  ];
  svg.appendChild(node("rect", { x: 20, y: 20, width: 960, height: 960, rx: 24, ry: 24, class: "sheet-bg" }));
  if (totals.length === 5) {
    drawFivePlayerSheet(svg, totals, center);
    applySheetTextBackdrops(svg);
    applySheetLineColorToSvg(svg);
    if (svg === el.poolSheet) bindInlinePlayerNameTargets(svg);
    return;
  }

  drawClassicFrame(svg);
  drawClassicSpokes(svg, corners, center);
  const slots = classicSlots(totals);
  slots.forEach((slot) => drawClassicSlot(svg, slot));

  const fullyClosed = totals.every((total) => total.closed);
  const poolKindLabel = state.poolClosingMode === "total" ? "общая" : "личная";
  svg.appendChild(node("circle", { cx: center.x, cy: center.y, r: g.centerRadius, class: fullyClosed ? "center-pool closed" : "center-pool" }));
  const centerValueOffset = -4;
  const centerLabelOffset = 34;
  svg.appendChild(textCentered(center.x, center.y + centerValueOffset, format(state.poolTarget), "sector-name center-value"));
  svg.appendChild(textCentered(center.x, center.y + centerLabelOffset, poolKindLabel, "sector-small center-label"));
  applySheetTextBackdrops(svg);
  applySheetLineColorToSvg(svg);
  if (svg === el.poolSheet) bindInlinePlayerNameTargets(svg);
}

function drawFivePlayerSheet(svg, totals, center) {
  const poolKindLabel = state.poolClosingMode === "total" ? "общая" : "личная";
  const outer = { x: 70, y: 35, width: 860, height: 930 };
  const inner = [
    { x: 500, y: 250 },
    { x: 735, y: 390 },
    { x: 650, y: 720 },
    { x: 350, y: 720 },
    { x: 265, y: 390 },
  ];

  svg.appendChild(node("polygon", { points: inner.map((point) => `${point.x},${point.y}`).join(" "), class: "sheet-border five-inner" }));

  [
    [70, 70, inner[0].x, inner[0].y],
    [500, 70, inner[0].x, inner[0].y],
    [930, 70, inner[0].x, inner[0].y],
    [930, 70, inner[1].x, inner[1].y],
    [930, 500, inner[1].x, inner[1].y],
    [930, 930, inner[2].x, inner[2].y],
    [500, 930, inner[2].x, inner[2].y],
    [70, 930, inner[3].x, inner[3].y],
    [70, 500, inner[4].x, inner[4].y],
    [70, 70, inner[4].x, inner[4].y],
    [500, center.y, inner[0].x, inner[0].y],
    [center.x, center.y, inner[1].x, inner[1].y],
    [center.x, center.y, inner[2].x, inner[2].y],
    [center.x, center.y, inner[3].x, inner[3].y],
    [center.x, center.y, inner[4].x, inner[4].y],
  ].forEach(([x1, y1, x2, y2]) => {
    svg.appendChild(node("line", { x1, y1, x2, y2, class: "sheet-soft five-guide" }));
  });

  const fullyClosed = totals.every((total) => total.closed);
  svg.appendChild(node("circle", { cx: center.x, cy: center.y, r: 68, class: fullyClosed ? "center-pool closed" : "center-pool" }));
  const centerValueOffset = -4;
  const centerLabelOffset = 36;
  svg.appendChild(textCentered(center.x, center.y + centerValueOffset, format(state.poolTarget), "sector-name center-value"));
  svg.appendChild(textCentered(center.x, center.y + centerLabelOffset, poolKindLabel, "sector-small center-label"));

  const configs = [
    { x: 500, y: 150, seat: "С", width: 400, height: 236, colWidth: 88, rowHeight: 68 },
    { x: 835, y: 500, seat: "В", rotate: -90, width: 380, height: 236, colWidth: 88, rowHeight: 68 },
    { x: 665, y: 825, seat: "Ю", width: 320, height: 236, colWidth: 72, rowHeight: 68 },
    { x: 335, y: 825, seat: "Ю-З", width: 320, height: 236, colWidth: 72, rowHeight: 68 },
    { x: 165, y: 500, seat: "С-З", rotate: 90, width: 380, height: 236, colWidth: 88, rowHeight: 68 },
  ];
  totals.forEach((total, index) => drawFivePlayerSlot(svg, total, configs[index]));
}

function drawFivePlayerSlot(svg, total, cfg) {
  const group = node("g", { class: "five-player-slot" });
  if (cfg.rotate) group.setAttribute("transform", `rotate(${cfg.rotate} ${cfg.x} ${cfg.y})`);
  svg.appendChild(group);
  const cardWidth = cfg.width || 280;
  const cardHeight = cfg.height || 220;
  group.appendChild(node("rect", { x: cfg.x - cardWidth / 2, y: cfg.y - cardHeight / 2, width: cardWidth, height: cardHeight, rx: 6, class: "five-player-card" }));
  const name = text(cfg.x, cfg.y - 66, `${cfg.seat} · ${total.name}`, "sector-name five-name editable-player-name", "middle");
  name.setAttribute("data-inline-player-index", total.index);
  name.setAttribute("tabindex", "0");
  name.setAttribute("role", "button");
  group.appendChild(name);
  drawScoreText(group, cfg.x, cfg.y - 10, total, cfg.y - 40);
  group.appendChild(sequenceText(cfg.x - 48, cfg.y - 20, "△", scoreHistory("mountain", total.index), "pool-track five-pool-track", "middle"));
  group.appendChild(sequenceText(cfg.x + 48, cfg.y - 20, "▶", scoreHistory("pool", total.index), "pool-track five-pool-track", "middle"));
  drawFiveWhistGrid(group, cfg.x, cfg.y + 78, total.index, cfg.colWidth || 62, cfg.rowHeight || 56);
}

function drawFiveWhistGrid(group, cx, cy, playerIndex, colWidth, rowHeight = 56) {
  const opponents = whistOpponents(playerIndex);
  const startX = cx - colWidth * 2;
  const startY = cy - rowHeight / 2;
  const hasWrittenWhists = opponents.some((opponent) => opponent.values.some((value) => value !== 0));
  group.appendChild(node("rect", { x: startX, y: startY, width: colWidth * 4, height: rowHeight, class: "whist-grid-box five-whist-grid" }));
  [1, 2, 3].forEach((col) => {
    group.appendChild(node("line", { x1: startX + col * colWidth, y1: startY, x2: startX + col * colWidth, y2: startY + rowHeight, class: "whist-grid-line" }));
  });
  opponents.forEach((opponent, col) => {
    const x = startX + col * colWidth + colWidth / 2;
    group.appendChild(text(x, startY - 10, fiveSeatLabel(opponent.index), "five-whist-label", "middle"));
    const textNode = whistCellText(x, cy, hasWrittenWhists ? opponent.values : [0], "whist-track five-whist-value");
    if (textNode) group.appendChild(textNode);
  });
}

function fiveSeatLabel(index) {
  return ["С", "В", "Ю", "Ю-З", "С-З"][index] || String(index + 1);
}

const CLASSIC_LAYOUT = {
  center: 500,
  outerMin: 110,
  outerMax: 890,
  sideMin: 200,
  sideMax: 800,
  innerMin: 250,
  innerMax: 750,
  guideMin: 70,
  guideMax: 930,
  cornerMin: 60,
  cornerMax: 940,
  centerRadius: 58,
  centerSafeRadius: 72,
  scoreGapFromSafeCircle: 46,
  scoreBlockWidth: 184,
  compactScoreBlockWidth: 92,
  scoreBlockHeight: 62,
  compactScoreBlockHeight: 62,
  scoreLineOffset: 2,
  compactScoreLineOffset: 2,
  labelBlockWidth: 124,
  labelBlockHeight: 44,
  labelDistance: 220,
  mountainDistance: 84,
};

function classicSeat(side) {
  if (side === "top") return { ux: 0, uy: -1, scoreAngle: 0, labelAngle: 0, flipScore: true };
  if (side === "right") return { ux: 1, uy: 0, scoreAngle: -90, labelAngle: -90 };
  if (side === "left") return { ux: -1, uy: 0, scoreAngle: 90, labelAngle: 90 };
  return { ux: 0, uy: 1, scoreAngle: 0, labelAngle: 0 };
}

function classicAxisPoint(seat, distance) {
  const c = CLASSIC_LAYOUT.center;
  return { x: c + seat.ux * distance, y: c + seat.uy * distance };
}

function classicScoreDistance(scoreBlockHeight = CLASSIC_LAYOUT.scoreBlockHeight) {
  const g = CLASSIC_LAYOUT;
  return g.centerSafeRadius + g.scoreGapFromSafeCircle + scoreBlockHeight / 2;
}

function classicLabelDistance() {
  return CLASSIC_LAYOUT.labelDistance;
}

function classicScoreMetrics(total = null) {
  const g = CLASSIC_LAYOUT;
  const hasDelta = total ? scoreDeltaFor(total) !== null : true;
  return {
    hasDelta,
    scoreBlockWidth: hasDelta ? g.scoreBlockWidth : g.compactScoreBlockWidth,
    scoreBlockHeight: hasDelta ? g.scoreBlockHeight : g.compactScoreBlockHeight,
  };
}

function classicSlotGeometry(side, metrics = classicScoreMetrics()) {
  const g = CLASSIC_LAYOUT;
  const seat = classicSeat(side);
  const score = classicAxisPoint(seat, classicScoreDistance(metrics.scoreBlockHeight));
  const label = classicAxisPoint(seat, classicLabelDistance(metrics.scoreBlockHeight));
  return {
    labelX: label.x,
    labelY: label.y,
    labelRotate: seat.labelAngle,
    scoreX: score.x,
    scoreY: score.y,
    scoreRotate: seat.scoreAngle,
    scoreBlockWidth: metrics.scoreBlockWidth,
    scoreBlockHeight: metrics.scoreBlockHeight,
    scoreLineOffset: metrics.hasDelta ? g.scoreLineOffset : g.compactScoreLineOffset,
  };
}
function drawClassicFrame(svg) {
  const g = CLASSIC_LAYOUT;
  [
    [g.outerMin, g.sideMax, g.outerMax, g.sideMax],
    [g.outerMin, g.sideMin, g.outerMax, g.sideMin],
    [g.sideMin, g.guideMin, g.sideMin, g.guideMax],
    [g.sideMax, g.guideMin, g.sideMax, g.guideMax],
    [g.innerMin, g.innerMin, g.innerMax, g.innerMin],
    [g.innerMin, g.innerMax, g.innerMax, g.innerMax],
    [g.innerMin, g.innerMin, g.innerMin, g.innerMax],
    [g.innerMax, g.innerMin, g.innerMax, g.innerMax],
  ].forEach(([x1, y1, x2, y2]) => {
    svg.appendChild(node("line", { x1, y1, x2, y2, class: "sheet-soft" }));
  });
}
function drawClassicSpokes(svg, corners, center) {
  corners.forEach((corner) => {
    svg.appendChild(node("line", { x1: center.x, y1: center.y, x2: corner.x, y2: corner.y, class: "sheet-spoke" }));
  });
}

function classicSlots(totals) {
  const emptyTop = totals.length === 3;
  const slots = [
    { side: "top", total: emptyTop ? null : totals[0] },
    { side: "right", total: emptyTop ? totals[0] : totals[1] },
    { side: "bottom", total: emptyTop ? totals[1] : totals[2] },
    { side: "left", total: emptyTop ? totals[2] : totals[3] },
  ];
  if (totals.length === 5) slots[0].extra = totals[4];
  return slots;
}

function drawClassicSlot(svg, slot) {
  if (!slot.total) {
    drawEmptySlot(svg, slot.side);
    return;
  }
  const cfg = slotConfig(slot.side);
  cfg.side = slot.side;
  const total = slot.total;
  Object.assign(cfg, classicSlotGeometry(slot.side, classicScoreMetrics(total)));

  const whistGroup = node("g", {
    class: "whist-summary",
    "data-player-index": total.index,
  });
  if (cfg.rotate) whistGroup.setAttribute("transform", `rotate(${cfg.rotate} ${cfg.cx} ${cfg.cy})`);
  svg.appendChild(whistGroup);
  drawWhistSummary(whistGroup, cfg, total);

  drawSlotLabel(svg, cfg, total.name, total.index);
  drawSlotScore(svg, cfg, total);
  drawPoolMountainTracks(svg, slot.side, total);

  if (slot.extra) {
    drawExtraPlayer(svg, slot.extra);
  }
}

function drawSlotLabel(svg, cfg, label, playerIndex) {
  const g = CLASSIC_LAYOUT;
  const group = node("g", { class: "classic-label-combo editable-player-name", "data-inline-player-index": playerIndex, tabindex: "0", role: "button" });
  if (cfg.labelRotate) group.setAttribute("transform", `rotate(${cfg.labelRotate} ${cfg.labelX} ${cfg.labelY})`);
  group.appendChild(node("rect", {
    x: cfg.labelX - g.labelBlockWidth / 2,
    y: cfg.labelY - g.labelBlockHeight / 2,
    width: g.labelBlockWidth,
    height: g.labelBlockHeight,
    rx: 7,
    ry: 7,
    class: "label-block-backdrop",
  }));
  group.appendChild(text(cfg.labelX, cfg.labelY, label, "sector-name", "middle"));
  svg.appendChild(group);
}
function drawSlotScore(svg, cfg, total) {
  if (!gameStarted()) return;
  drawClassicScoreBlock(svg, cfg, total);
}

function drawClassicScoreBlock(svg, cfg, total) {
  const group = node("g", { class: "score-combo classic-score-combo" });
  if (cfg.scoreRotate) group.setAttribute("transform", `rotate(${cfg.scoreRotate} ${cfg.scoreX} ${cfg.scoreY})`);
  group.appendChild(node("rect", {
    x: cfg.scoreX - cfg.scoreBlockWidth / 2,
    y: cfg.scoreY - cfg.scoreBlockHeight / 2,
    width: cfg.scoreBlockWidth,
    height: cfg.scoreBlockHeight,
    rx: 7,
    ry: 7,
    class: "score-block-backdrop",
  }));
  const delta = scoreDeltaFor(total);
  const scoreLine = node("text", {
    x: cfg.scoreX,
    y: cfg.scoreY + cfg.scoreLineOffset,
    class: total.net >= 0 ? "sector-text score-line positive" : "sector-text score-line negative",
    "text-anchor": "middle",
    "dominant-baseline": "middle",
  });
  const main = node("tspan", { class: "score-main-svg" });
  main.textContent = formatSigned(total.net);
  scoreLine.appendChild(main);
  if (delta !== null) {
    const deltaSpan = node("tspan", { class: `score-delta-svg score-inline-delta ${scoreDeltaClass(delta)}`, dx: 8 });
    deltaSpan.textContent = `[${formatSigned(delta)}]`;
    scoreLine.appendChild(deltaSpan);
  }
  group.appendChild(scoreLine);
  svg.appendChild(group);
}
function slotConfig(side) {
  const g = CLASSIC_LAYOUT;
  const geometry = classicSlotGeometry(side);
  if (side === "top") {
    return {
      cx: g.center, cy: 130, whistY: 130, rotate: 0,
      ...geometry,
      emptyX: g.center, emptyY: 292,
    };
  }
  if (side === "right") {
    return {
      cx: g.outerMax, cy: g.center, whistY: g.center, rotate: -90,
      ...geometry,
      emptyX: 835, emptyY: g.center, emptyRotate: -90,
    };
  }
  if (side === "bottom") {
    return {
      cx: g.center, cy: 870, whistY: 870, rotate: 0,
      ...geometry,
      emptyX: g.center, emptyY: 785,
    };
  }
  return {
    cx: g.outerMin, cy: g.center, whistY: g.center, rotate: 90,
    ...geometry,
    emptyX: 165, emptyY: g.center, emptyRotate: 90,
  };
}
function drawPoolMountainTracks(svg, side, total) {
  if (!gameStarted()) return;
  const cfg = trackConfig(side);
  const group = node("g", {
    class: "player-tracks",
    "data-player-index": total.index,
  });
  const poolLine = drawPlayerTrackLine(group, cfg.pool, "▶", scoreHistory("pool", total.index), "pool-value-track");
  const mountainLine = drawPlayerTrackLine(group, cfg.mountain, "△", scoreHistory("mountain", total.index), "mountain-track");
  if (state.poolClosingMode === "each" && total.closed) {
    drawClosedPoolMarker(group, cfg.closed, side);
  }
  svg.appendChild(group);
  centerPoolTrackInCorridor(svg, poolLine, side);
  centerSvgTextOnPoint(mountainLine, cfg.mountain.x, cfg.mountain.y);
}

function drawPlayerTrackLine(group, cfg, label, values, semanticClass) {
  const line = sequenceText(cfg.x, cfg.y, label, values, `pool-track sector-track ${semanticClass}`, cfg.anchor || "start");
  if (cfg.rotate) line.setAttribute("transform", `rotate(${cfg.rotate} ${cfg.x} ${cfg.y})`);
  group.appendChild(line);
  return line;
}

function drawClosedPoolMarker(group, cfg, side) {
  const marker = text(cfg.x, cfg.y, "закрыл >>>", "closed-text pool-closed-marker", "middle");
  marker.setAttribute("data-side", side);
  marker.setAttribute("dominant-baseline", "middle");
  if (cfg.rotate) marker.setAttribute("transform", `rotate(${cfg.rotate} ${cfg.x} ${cfg.y})`);
  group.appendChild(marker);
}

function centerPoolTrackInCorridor(svg, line, side) {
  if (!line || typeof line.getBoundingClientRect !== "function" || typeof svg.createSVGPoint !== "function") return;
  const rect = line.getBoundingClientRect();
  if (!rect.width && !rect.height) return;
  const center = svgPoint(svg, rect.left + rect.width / 2, rect.top + rect.height / 2);
  const target = side === "right" ? 775 : side === "left" ? 225 : side === "bottom" ? 775 : 225;
  const dx = side === "left" || side === "right" ? target - center.x : 0;
  const dy = side === "top" || side === "bottom" ? target - center.y : 0;
  if (Math.abs(dx) < 0.1 && Math.abs(dy) < 0.1) return;
  const existing = line.getAttribute("transform") || "";
  line.setAttribute("transform", `translate(${formatSvgNumber(dx)} ${formatSvgNumber(dy)})${existing ? ` ${existing}` : ""}`);
}

function centerSvgTextOnPoint(textNode, targetX, targetY) {
  const parent = textNode?.parentNode;
  const svg = textNode?.ownerSVGElement;
  if (!parent || !svg || typeof textNode.getBoundingClientRect !== "function" || typeof svg.createSVGPoint !== "function") return;
  const matrix = parent.getScreenCTM?.();
  if (!matrix) return;
  const rect = textNode.getBoundingClientRect();
  if (!rect.width && !rect.height) return;
  const point = svg.createSVGPoint();
  point.x = rect.left + rect.width / 2;
  point.y = rect.top + rect.height / 2;
  const center = point.matrixTransform(matrix.inverse());
  const dx = targetX - center.x;
  const dy = targetY - center.y;
  if (Math.abs(dx) < 0.1 && Math.abs(dy) < 0.1) return;
  const existing = textNode.getAttribute("transform") || "";
  textNode.setAttribute("transform", `translate(${formatSvgNumber(dx)} ${formatSvgNumber(dy)})${existing ? ` ${existing}` : ""}`);
}

function svgPoint(svg, clientX, clientY) {
  const point = svg.createSVGPoint();
  point.x = clientX;
  point.y = clientY;
  const matrix = svg.getScreenCTM();
  return matrix ? point.matrixTransform(matrix.inverse()) : point;
}

function formatSvgNumber(value) {
  return Number(value.toFixed(3));
}

function trackConfig(side) {
  const g = CLASSIC_LAYOUT;
  if (side === "top") return {
    pool: { x: 270, y: 225, anchor: "start" },
    mountain: { x: g.center, y: g.center - g.mountainDistance, anchor: "middle" },
    closed: { x: 690, y: 225 },
  };
  if (side === "right") return {
    pool: { x: 775, y: 730, rotate: -90, anchor: "start" },
    mountain: { x: g.center + g.mountainDistance, y: g.center, rotate: -90, anchor: "middle" },
    closed: { x: 775, y: 310, rotate: -90 },
  };
  if (side === "bottom") return {
    pool: { x: 270, y: 775, anchor: "start" },
    mountain: { x: g.center, y: g.center + g.mountainDistance, anchor: "middle" },
    closed: { x: 690, y: 775 },
  };
  return {
    pool: { x: 225, y: 270, rotate: 90, anchor: "start" },
    mountain: { x: g.center - g.mountainDistance, y: g.center, rotate: 90, anchor: "middle" },
    closed: { x: 225, y: 690, rotate: 90 },
  };
}
function drawEmptySlot(svg, side) {
  const cfg = slotConfig(side);
  const group = node("g", {});
  if (cfg.emptyRotate) group.setAttribute("transform", `rotate(${cfg.emptyRotate} ${cfg.emptyX} ${cfg.emptyY})`);
  group.appendChild(whistVectorCell(cfg.emptyX, cfg.emptyY, "X", 46, 44, "whist-track missing-whist", null));
  svg.appendChild(group);
}

function drawExtraPlayer(svg, total) {
  const group = node("g", {});
  group.appendChild(text(500, 242, total.name, "sector-name", "middle"));
  drawScoreText(group, 500, 326, total, 278);
  group.appendChild(text(500, 360, `(П ${format(total.pool)} / Г ${format(total.mountain)} / В ${format(total.written)})`, "sector-small", "middle"));
  svg.appendChild(group);
}

function drawScoreText(group, x, y, total, deltaY = y - 40) {
  if (!gameStarted()) return;
  const scoreGroup = node("g", { class: "score-combo" });
  scoreGroup.appendChild(text(x, y, formatSigned(total.net), total.net >= 0 ? "sector-text positive" : "sector-text negative", "middle"));
  const delta = scoreDeltaFor(total);
  if (delta !== null) {
    scoreGroup.appendChild(text(x, deltaY, `[${formatSigned(delta)}]`, `score-delta-svg ${scoreDeltaClass(delta)}`, "middle"));
  }
  group.appendChild(scoreGroup);
}

function scoreHistory(area, index) {
  ensureScoreLog();
  if (!gameStarted()) return [];
  if (!scoresVisible()) return [0];
  return markLastChangedValues(
    (state.scoreLog[area]?.[index] || [0]).slice(-2).map((value) => Number(value || 0)),
    Boolean(state.lastChanged?.[area]?.[index]),
  );
}

function whistHistory(playerIndex, targetIndex) {
  ensureScoreLog();
  if (!gameStarted()) return [];
  if (!scoresVisible()) return [0];
  return markLastChangedValues(
    (state.scoreLog.whists?.[playerIndex]?.[targetIndex] || [0]).slice(-2).map((value) => Number(value || 0)),
    Boolean(state.lastChanged?.whists?.[playerIndex]?.[targetIndex]),
  );
}

function markLastChangedValues(values, changed) {
  if (!changed || values.length === 0) return values;
  return values.map((value, index) => index === values.length - 1 ? { value, changed: true } : value);
}

function sequenceText(x, y, label, values, className, anchor = "start") {
  const item = node("text", { x, y, class: className, "text-anchor": anchor, "dominant-baseline": "middle" });
  if (label) {
    const labelSpan = node("tspan", {});
    labelSpan.textContent = `${label} `;
    item.appendChild(labelSpan);
  }
  values.forEach((value, index) => {
    const changed = isChangedValue(value);
    const classes = [
      index < values.length - 1 ? "crossed" : "",
      changed ? "last-change" : "",
    ].filter(Boolean).join(" ");
    const part = node("tspan", classes ? { class: classes } : {});
    part.textContent = `${formatTrackValue(value)}${index < values.length - 1 ? ". " : ""}`;
    item.appendChild(part);
  });
  return item;
}

function formatTrackValue(value) {
  if (value && typeof value === "object") return formatTrackValue(value.value);
  return typeof value === "string" ? value : format(value);
}

function drawWhistSummary(group, cfg, total) {
  const opponents = whistOpponents(total.index);
  const hasWrittenWhists = opponents.some((opponent) => opponent.values.some((value) => value !== 0));
  drawWhistGrid(group, cfg, opponents, hasWrittenWhists);
}

function whistOpponents(playerIndex) {
  return state.players
    .map((name, index) => ({ name, index, values: whistHistory(playerIndex, index) }))
    .filter((opponent) => opponent.index !== playerIndex);
}

function drawWhistGrid(group, cfg, opponents, hasWrittenWhists) {
  const colWidth = cfg.colWidth || 130;
  const rowHeight = cfg.rowHeight || 88;
  const startX = cfg.cx - colWidth * 1.5;
  const startY = cfg.whistY - rowHeight / 2;
  group.appendChild(node("rect", {
    x: startX,
    y: startY,
    width: colWidth * 3,
    height: rowHeight,
    class: "whist-grid-box",
  }));
  [1, 2].forEach((col) => {
    group.appendChild(node("line", {
      x1: startX + col * colWidth,
      y1: startY,
      x2: startX + col * colWidth,
      y2: startY + rowHeight,
      class: "whist-grid-line",
    }));
  });
  const columns = whistColumns(totalIndexFromOpponents(opponents), opponents);
  columns.forEach((column, col) => {
    const sideClass = cfg.side ? `whist-side-${cfg.side}` : "";
    const className = [
      column.missing ? "whist-track missing-whist" : "whist-track",
      sideClass,
    ].filter(Boolean).join(" ");
    const values = !gameStarted() ? (column.missing ? ["X"] : []) : column.missing ? ["X"] : hasWrittenWhists ? column.opponent.values : [0];
    const cellX = startX + col * colWidth + colWidth / 2;
    const cellY = startY + rowHeight / 2;
    const textNode = whistCellText(cellX, cellY, values, className);
    if (textNode) {
      if (!column.missing) textNode.setAttribute("data-target-index", column.opponent.index);
      group.appendChild(textNode);
    }
  });
}

function whistCellText(x, y, values, className) {
  if (!values.length) return null;
  const formatted = values.map(formatTrackValue);
  const isFivePlayerValue = className.includes("five-whist-value");
  const displayValue = formatted[0].toUpperCase();
  const height = isFivePlayerValue ? 46 : 44;
  if (formatted.length === 1 && displayValue === "X") {
    return whistVectorCell(x, y, displayValue, isFivePlayerValue ? 48 : 46, height, className, values[0]);
  }
  const textWidth = formatted.reduce((sum, value, index) => sum + value.length + (index < formatted.length - 1 ? 2 : 0), 0);
  const width = Math.max(isFivePlayerValue ? 48 : 46, textWidth * (isFivePlayerValue ? 14 : 17) + 14);
  return whistVectorSequenceCell(x, y, formatted, values, width, height, className);
}

function whistHtmlCell(x, y, value, width, height, className, rawValue) {
  const group = node("g", { class: "whist-cell-combo" });
  const object = node("foreignObject", {
    x: x - width / 2,
    y: y - height / 2,
    width,
    height,
    class: "whist-cell-object",
  });
  const box = document.createElement("div");
  box.className = ["whist-cell-html", className].filter(Boolean).join(" ");
  const span = document.createElement("span");
  if (isChangedValue(rawValue)) span.className = "last-change";
  span.textContent = value;
  box.appendChild(span);
  object.appendChild(box);
  group.appendChild(object);
  return group;
}

function whistVectorSequenceCell(x, y, formatted, values, width, height, className) {
  const isFivePlayerValue = className.includes("five-whist-value");
  const group = node("g", { class: "whist-vector-cell" });
  group.appendChild(node("rect", {
    x: x - width / 2,
    y: y - height / 2,
    width,
    height,
    rx: 7,
    ry: 7,
    class: "whist-cell-backdrop",
  }));
  const textNode = node("text", {
    x,
    y,
    class: ["whist-vector-text", isFivePlayerValue ? "five-whist-value" : ""].filter(Boolean).join(" "),
    "text-anchor": "middle",
    "dominant-baseline": "middle",
    "alignment-baseline": "middle",
    dy: isFivePlayerValue ? "0.08em" : "0.10em",
  });
  formatted.forEach((value, index) => {
    const classes = [
      index < formatted.length - 1 ? "crossed" : "",
      isChangedValue(values[index]) ? "last-change" : "",
    ].filter(Boolean).join(" ");
    const span = node("tspan", classes ? { class: classes } : {});
    span.textContent = `${value}${index < formatted.length - 1 ? ". " : ""}`;
    textNode.appendChild(span);
  });
  group.appendChild(textNode);
  return group;
}
function whistVectorCell(x, y, value, width, height, className, rawValue) {
  const isMissing = className.includes("missing-whist");
  const isLastChange = isChangedValue(rawValue);
  const isFivePlayerValue = className.includes("five-whist-value");
  const group = node("g", { class: "whist-vector-cell" });
  group.appendChild(node("rect", {
    x: x - width / 2,
    y: y - height / 2,
    width,
    height,
    rx: 7,
    ry: 7,
    class: "whist-cell-backdrop",
  }));
  const glyphClass = ["whist-vector-glyph", isMissing ? "missing-whist" : "", isLastChange ? "last-change" : ""].filter(Boolean).join(" ");
  if (value === "X") {
    const half = isFivePlayerValue ? 10 : 11;
    group.appendChild(node("line", { x1: x - half, y1: y - half, x2: x + half, y2: y + half, class: glyphClass }));
    group.appendChild(node("line", { x1: x + half, y1: y - half, x2: x - half, y2: y + half, class: glyphClass }));
    return group;
  }

  const textNode = node("text", {
    x,
    y,
    class: ["whist-vector-text", isFivePlayerValue ? "five-whist-value" : "", isLastChange ? "last-change" : ""].filter(Boolean).join(" "),
    "text-anchor": "middle",
    "dominant-baseline": "middle",
    "alignment-baseline": "middle",
    dy: isFivePlayerValue ? "0.08em" : "0.10em",
  });
  textNode.textContent = value;
  group.appendChild(textNode);
  return group;
}

function totalIndexFromOpponents(opponents) {
  const opponentIndexes = opponents.map((opponent) => opponent.index);
  return state.players.findIndex((_, index) => !opponentIndexes.includes(index));
}

function whistColumns(playerIndex, opponents) {
  const opponentByIndex = new Map(opponents.map((opponent) => [opponent.index, opponent]));
  const columnFromIndex = (index) => {
    if (index === null) return { missing: true };
    return { opponent: opponentByIndex.get(index) };
  };

  if (state.players.length === 3) {
    const columnsByPlayer = [
      [1, 2, null],
      [2, null, 0],
      [null, 0, 1],
    ];
    return columnsByPlayer[playerIndex].map(columnFromIndex);
  }

  if (state.players.length === 4) {
    const columnsByPlayer = [
      [1, 2, 3],
      [2, 3, 0],
      [3, 0, 1],
      [0, 1, 2],
    ];
    return columnsByPlayer[playerIndex].map(columnFromIndex);
  }

  return opponents.slice(0, 3).map((opponent) => ({ opponent }));
}

function wrappedSequenceText(x, y, label, values, className, maxChars, anchor = "start") {
  const item = node("text", { x, y, class: className, "text-anchor": anchor, "dominant-baseline": "middle" });
  let currentLength = 0;
  const chunks = [
    ...(label ? [{ text: `${label} `, crossed: false }] : []),
    ...values.map((value, index) => ({
      text: `${formatTrackValue(value)}${index < values.length - 1 ? ". " : ""}`,
      crossed: index < values.length - 1,
      last: isChangedValue(value),
    })),
  ];
  chunks.forEach((chunk, index) => {
    if (index > 0 && currentLength + chunk.text.length > maxChars) {
      const breakSpan = node("tspan", { x, dy: 20 });
      breakSpan.textContent = "";
      item.appendChild(breakSpan);
      currentLength = 0;
    }
    const className = [chunk.crossed ? "crossed" : "", chunk.last ? "last-change" : ""].filter(Boolean).join(" ");
    const attrs = className ? { class: className } : {};
    const span = node("tspan", attrs);
    span.textContent = chunk.text;
    item.appendChild(span);
    currentLength += chunk.text.length;
  });
  return item;
}

function isChangedValue(value) {
  return Boolean(value && typeof value === "object" && value.changed);
}

function renderScoreTable(totals) {
  const sortedTotals = totals.slice().sort((a, b) => {
    const scoreDelta = b.net - a.net;
    if (scoreDelta) return scoreDelta;
    return a.index - b.index;
  });
  el.scoreBody.innerHTML = sortedTotals.map((total) => `
    <tr>
      <td><span class="score-player editable-player-name" role="button" tabindex="0" data-inline-player-index="${total.index}">${participantAvatarHtml(participantForPlayer(total.index))}<span>${escapeHtml(total.name)}</span></span></td>
      <td>${format(total.pool)}</td>
      <td>${format(total.mountain)}</td>
      <td>${format(total.written)}</td>
      <td class="${total.net >= 0 ? "positive" : "negative"}">${scoreCellHtml(total)}</td>
    </tr>
  `).join("");
  bindInlinePlayerNameTargets(el.scoreBody);
}

function canEditPlayerName(playerIndex) {
  if (!gameStarted() || isGameReadOnly()) return false;
  ensureSeatModel();
  if (state.creatorParticipantId === localParticipantId()) return true;
  const assignment = participantSeat(state.seatAssignments, localParticipantId());
  const seat = assignment && state.seats.find((item) => item.id === assignment.seatId);
  return seat?.playerIndex === Number(playerIndex);
}

function bindInlinePlayerNameTargets(root) {
  root?.querySelectorAll("[data-inline-player-index]").forEach((target) => {
    const index = Number(target.dataset.inlinePlayerIndex);
    target.classList.toggle("is-name-editable", canEditPlayerName(index));
    target.addEventListener("click", (event) => beginInlinePlayerNameEdit(index, event.currentTarget));
    target.addEventListener("keydown", (event) => {
      if (event.key === "Enter" || event.key === " ") { event.preventDefault(); beginInlinePlayerNameEdit(index, event.currentTarget); }
    });
  });
}

function beginInlinePlayerNameEdit(playerIndex, target) {
  if (!canEditPlayerName(playerIndex) || document.querySelector(".inline-player-name-editor")) return;
  const editor = document.createElement("span");
  editor.className = "inline-player-name-editor";
  editor.contentEditable = "plaintext-only";
  editor.textContent = state.players[playerIndex] || "";
  editor.setAttribute("role", "textbox");
  editor.setAttribute("aria-label", `Имя игрока ${playerIndex + 1}`);
  editor.setAttribute("aria-multiline", "false");
  const svgTarget = target instanceof SVGElement;
  let host = target;
  let originalText = target;
  let foreignObject = null;
  if (svgTarget) {
    originalText = target.matches("text") ? target : target.querySelector("text.sector-name, text.five-name");
    const bbox = originalText.getBBox();
    const editorWidth = Math.max(80, bbox.width + 16);
    const editorHeight = Math.max(36, bbox.height + 10);
    foreignObject = node("foreignObject", {
      x: bbox.x + bbox.width / 2 - editorWidth / 2,
      y: bbox.y + bbox.height / 2 - editorHeight / 2,
      width: editorWidth,
      height: editorHeight,
      class: "inline-player-name-host",
    });
    foreignObject.appendChild(editor);
    host = target.matches("text") ? target.parentNode : target;
    host.appendChild(foreignObject);
  } else {
    originalText = target.querySelector(":scope > span:last-child") || target;
    target.classList.add("is-inline-editing");
    target.appendChild(editor);
  }
  const typography = getComputedStyle(originalText);
  editor.style.fontFamily = typography.fontFamily;
  editor.style.fontSize = typography.fontSize;
  editor.style.fontWeight = typography.fontWeight;
  editor.style.lineHeight = typography.lineHeight;
  editor.style.letterSpacing = typography.letterSpacing;
  originalText.style.visibility = "hidden";
  editor.focus();
  const moveCaretToEnd = () => {
    const range = document.createRange();
    range.selectNodeContents(editor);
    range.collapse(false);
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
  };
  moveCaretToEnd();
  let done = false;
  const finish = async (save) => {
    if (done) return;
    done = true;
    const value = editor.textContent.trim();
    originalText.style.visibility = "";
    target.classList.remove("is-inline-editing");
    (foreignObject || editor).remove();
    if (!save || !value || value === state.players[playerIndex]) return;
    const seat = state.seats.find((item) => item.playerIndex === playerIndex);
    state.players[playerIndex] = value;
    if (seat) seat.nameLocked = true;
    const participant = participantForPlayer(playerIndex);
    if (participant) participant.name = value;
    refresh();
    saveAutosavedGame({ type: "player-renamed", payload: { seatId: seat?.id || null, playerIndex, name: value } });
    await persistCurrentGameBeforeSwitch();
  };
  editor.addEventListener("input", () => {
    if (editor.textContent.length <= 40) return;
    editor.textContent = editor.textContent.slice(0, 40);
    moveCaretToEnd();
  });
  editor.addEventListener("keydown", (event) => {
    if (event.key === "Enter") { event.preventDefault(); void finish(true); }
    if (event.key === "Escape") { event.preventDefault(); void finish(false); }
  });
  editor.addEventListener("blur", () => void finish(true), { once: true });
}

async function reconcileCompletedResult(finishedEarly = false) {
  if (!isDurableAccount(currentAuthUser) || !userGameRepository || state.lifecycleStatus !== "completed") return;
  ensureSeatModel();
  const assignment = participantSeat(state.seatAssignments, localParticipantId());
  const seat = assignment && state.seats.find((item) => item.id === assignment.seatId);
  if (!seat) return;
  const totals = calculateTotals();
  const own = totals.find((item) => item.index === seat.playerIndex);
  if (!own) return;
  const max = Math.max(...totals.map((item) => item.net));
  const min = Math.min(...totals.map((item) => item.net));
  const allEqual = max === min;
  await userGameRepository.saveCompletedResult(currentAuthUser, { gameId: state.gameId, conventionStatsId: state.conventionStatsId || `custom:${state.convention}`, net: own.net, won: !allEqual && own.net === max, lost: !allEqual && own.net === min, positive: own.net > 0, negative: own.net < 0, zero: own.net === 0, finishedEarly, completedAt: Number(state.completedAt || Date.now()) });
}

const PARTICIPANT_AVATAR_FALLBACK_HTML = `<span class="score-avatar score-avatar-fallback" aria-hidden="true"><svg viewBox="0 0 24 24"><circle cx="12" cy="8" r="3.25"></circle><path d="M5.5 19c.8-3.6 3-5.4 6.5-5.4s5.7 1.8 6.5 5.4"></path></svg></span>`;

function participantAvatarHtml(participant) {
  // Google profile photos (lh3.googleusercontent.com) are often refused when a Referer
  // is sent, so request them without one.
  if (participant?.avatarUrl) return `<img class="score-avatar" src="${escapeHtml(participant.avatarUrl)}" alt="" referrerpolicy="no-referrer">`;
  return PARTICIPANT_AVATAR_FALLBACK_HTML;
}

// A photo that still fails to load (expired URL, offline) falls back to the person icon
// instead of a broken image. Image errors do not bubble, hence the capture listener.
document.addEventListener("error", (event) => {
  const target = event.target;
  if (target instanceof HTMLImageElement && target.classList.contains("score-avatar")) {
    target.outerHTML = PARTICIPANT_AVATAR_FALLBACK_HTML;
  } else if (target instanceof HTMLImageElement && target.id === "accountAvatar") {
    target.hidden = true;
  }
}, true);

function scoreCellHtml(total) {
  const delta = scoreDeltaFor(total);
  if (delta === null) return format(total.net);
  return `${format(total.net)} <span class="score-delta ${scoreDeltaClass(delta)}">(${formatSigned(delta)})</span>`;
}

function renderHistory() {
  el.historyList.innerHTML = state.history.slice().reverse().map((item) => `<li>${historyItemHtml(item)}</li>`).join("");
}

function historyItemHtml(item) {
  const marker = "\n[[history-details]]\n";
  const text = String(item || "");
  if (!text.includes(marker)) return escapeHtml(text);
  const [summary, details] = text.split(marker);
  return `${escapeHtml(summary)}${details || ""}`;
}

async function resetScores() {
  if (isGameReadOnly()) return;
  const confirmed = await requestAppConfirmation({
    title: "Очистить партию?",
    message: "Все очки и журнал этой партии будут очищены. Саму партию и её общую ссылку мы сохраним.",
    confirmLabel: "Очистить",
    danger: true
  });
  if (!confirmed) return;
  undoStack.push(cloneState());
  redoStack = [];
  state.pool = state.players.map(() => 0);
  state.mountain = state.players.map(() => 0);
  state.whists = state.players.map(() => state.players.map(() => 0));
  state.scoreLog = createScoreLog();
  state.lastScoreDelta = state.players.map(() => 0);
  state.lastChanged = null;
  state.scoresCalculated = state.scoreCountingMode !== "manual";
  state.raspassLevel = 0;
  state.history = [];
  closeConventionModal();
  refresh();
  saveAutosavedGame({ type: "manual-adjustment", payload: { area: "game-reset" } });
}

async function newGame() {
  await openNewGameSetup();
}

function currentGameNeedsResetWarning() {
  if (!gameStarted()) return false;
  const hasEntries = state.history.length
    || sum(state.pool.map((value) => Math.abs(Number(value || 0))))
    || sum(state.mountain.map((value) => Math.abs(Number(value || 0))))
    || sum(state.whists.flat().map((value) => Math.abs(Number(value || 0))));
  const unfinished = !calculateTotals().every((total) => total.closed);
  return Boolean(hasEntries || unfinished);
}

function saveGame() {
  if (!gameStarted()) {
    saveConventionFile();
    return;
  }
  const snapshot = syncCoordinator?.currentSnapshot();
  downloadJson("preferans.pref.json", {
    format: "preferans-game-v3",
    schemaVersion: GAME_SCHEMA_VERSION,
    gameId: state.gameId,
    revision: Number(restoredSyncMetadata?.revision ?? snapshot?.revision ?? 0),
    state: cloneState(),
    pendingEvents: syncCoordinator?.pendingEvents() || restoredSyncMetadata?.pendingEvents || [],
    exportedAt: new Date().toISOString(),
  });
}

function saveConventionFile() {
  downloadJson("preferans-convention.pref-convention.json", {
    type: "preferans-convention",
    convention: currentConvention(),
  });
}

function downloadJson(filename, payload) {
  const data = JSON.stringify(payload, null, 2);
  const blob = new Blob([data], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

function loadGame(event) {
  const file = event.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const loaded = JSON.parse(reader.result);
      if (isConventionFile(loaded)) {
        importConventionFile(loaded);
        event.target.value = "";
        return;
      }
      const versionedGame = ["preferans-game-v2", "preferans-game-v3"].includes(loaded?.format);
      const loadedState = versionedGame && loaded?.state ? loaded.state : loaded;
      activeSharedGameId = null;
      Object.assign(state, normalizeState(loadedState));
      restoredSyncMetadata = versionedGame
        ? {
            revision: Number(loaded.revision || 0),
            stateHash: String(loaded.stateHash || ""),
            pendingEvents: Array.isArray(loaded.pendingEvents) ? loaded.pendingEvents : [],
          }
        : null;
      undoStack = [];
      redoStack = [];
      document.body.classList.add("game-started");
      document.body.classList.toggle("game-completed", state.lifecycleStatus === "completed");
      activeSharedGameId = normalizeGameId(state.gameId);
      if (activeSharedGameId) {
        storeLastSharedGameId(activeSharedGameId);
        setGameUrl(activeSharedGameId);
        subscribeRemoteGame(activeSharedGameId);
      } else {
        clearGameUrl();
      }
      closeConventionModal();
  renderConventionOptions();
      el.convention.value = state.convention;
      el.poolTarget.value = state.poolTarget;
      el.themeColor.value = state.themeColor;
      el.buttonTextColor.value = state.buttonTextColor;
      el.headerButtonColor.value = state.headerButtonColor;
      el.headerColor.value = state.headerColor;
      el.backgroundColor.value = state.backgroundColor;
      el.clothColor.value = state.clothColor;
      el.textBackdropColor.value = state.textBackdropColor;
      el.scoreCountingMode.value = state.scoreCountingMode;
      el.poolClosingMode.value = state.poolClosingMode;
      el.playerCount.value = state.players.length;
      applyTheme();
      renderSetupPlayers();
      hydrateSelectors();
      renderRoundRows();
      refresh();
      saveAutosavedGame();
    } catch (error) {
      showMessage("Не удалось загрузить файл.");
    }
  };
  reader.readAsText(file);
  event.target.value = "";
}

function isConventionFile(source) {
  return source?.type === "preferans-convention" || (source?.convention && !source.players && !source.pool);
}

function importConventionFile(source) {
  if (gameStarted()) {
    showMessage("Конвенцию можно загрузить до старта новой партии.");
    return;
  }
  const convention = normalizeConventionConfig(source.convention || source);
  convention.name = uniqueConventionName(convention.name || "Своя конвенция");
  state.customConventions.push(convention);
  state.convention = convention.name;
  renderConventionOptions();
  el.convention.value = state.convention;
  renderConventionPanel();
  showMessage("Конвенция загружена.");
}

// Firestore collaboration and remote state synchronization
function accountPanelElement() {
  return document.querySelector(".account-panel");
}

function mountAccountPanel(container, { dialog = false } = {}) {
  const panel = accountPanelElement();
  if (!panel || !container) return panel;
  if (panel.parentElement !== container) container.appendChild(panel);
  panel.setAttribute("role", dialog ? "dialog" : "region");
  if (dialog) panel.setAttribute("aria-modal", "true");
  else panel.removeAttribute("aria-modal");
  const close = el.closeAccountButton;
  if (close) {
    close.classList.toggle("account-page-back", !dialog);
    close.classList.toggle("close-button", dialog);
    close.setAttribute("aria-label", dialog ? "Закрыть" : "Назад");
    close.innerHTML = dialog
      ? '<span class="ui-icon" data-icon="close" aria-hidden="true"></span>'
      : '<span class="ui-icon" data-icon="back" aria-hidden="true"></span><span>Назад</span>';
  }
  return panel;
}

function openAccountModal() {
  if (!isDurableAccount(currentAuthUser)) {
    setAccountAuthMode(isPendingEmailAccount(currentAuthUser) ? "verify-email" : "sign-in");
    const panel = mountAccountPanel(el.accountModal, { dialog: true });
    setMobileSidebarOpen(false);
    setOverlayOpen(el.accountModal, true, accountReady ? (isPendingEmailAccount(currentAuthUser) ? el.resendVerificationButton : el.googleSignInButton) : panel);
    if (isPendingEmailAccount(currentAuthUser)) startVerificationWatch();
    return;
  }
  mountAccountPanel(el.accountPage);
  showAccountSection("overview");
  appViewBeforeOverlay = activeAppView;
  closeProfileMenu();
  navigateAppView("account");
  void refreshAccountGames();
}

function showAccountSection(section) {
  const games = section === "games";
  if (el.accountOverviewSection) el.accountOverviewSection.hidden = games;
  if (el.accountGamesSection) el.accountGamesSection.hidden = !games;
  el.accountOverviewTab?.classList.toggle("is-active", !games);
  el.accountGamesTab?.classList.toggle("is-active", games);
  el.accountOverviewTab?.setAttribute("aria-selected", games ? "false" : "true");
  el.accountGamesTab?.setAttribute("aria-selected", games ? "true" : "false");
}

function closeAccountModal() {
  stopVerificationWatch();
  if (el.accountModal?.classList.contains("open")) {
    setOverlayOpen(el.accountModal, false);
    mountAccountPanel(el.accountPage);
  } else if (activeAppView === "account") {
    returnFromAppPage();
  }
  setAccountMessage("");
}

function isPendingEmailAccount(user) {
  return Boolean(user && !user.isAnonymous && !isDurableAccount(user));
}

function setAccountAuthMode(mode) {
  accountAuthMode = ["sign-in", "sign-up", "reset-password", "verify-email"].includes(mode) ? mode : "sign-in";
  renderAccountState();
}

function toggleEmailAuthMode() {
  setAccountAuthMode(accountAuthMode === "sign-in" ? "sign-up" : "sign-in");
  setAccountMessage("");
  requestAnimationFrame(() => el.accountEmail?.focus());
}

function renderAccountAuthMode() {
  const pending = isPendingEmailAccount(currentAuthUser);
  const durable = isDurableAccount(currentAuthUser);
  const mode = pending ? "verify-email" : accountAuthMode;
  const titles = { "sign-in": "Вход", "sign-up": "Создать аккаунт", "reset-password": "Сброс пароля", "verify-email": "Подтвердите email" };
  const intros = {
    "sign-in": "Играть можно без регистрации. Вход нужен, чтобы видеть свои партии на разных устройствах.",
    "sign-up": "Создайте аккаунт, чтобы синхронизировать партии между устройствами.",
    "reset-password": "Укажите email — мы отправим ссылку для создания нового пароля."
  };
  if (el.accountTitle) el.accountTitle.textContent = durable && !accountSignInInProgress ? "Профиль" : titles[mode];
  if (el.accountIntro && intros[mode]) el.accountIntro.textContent = intros[mode];
  if (el.googleSignInButton) el.googleSignInButton.hidden = mode !== "sign-in";
  if (el.accountDivider) el.accountDivider.hidden = mode !== "sign-in";
  if (el.accountPasswordField) el.accountPasswordField.hidden = mode === "reset-password";
  if (el.accountPassword) {
    el.accountPassword.required = mode !== "reset-password";
    el.accountPassword.autocomplete = mode === "sign-up" ? "new-password" : "current-password";
  }
  if (el.emailSignInButton) el.emailSignInButton.textContent = mode === "sign-up" ? "Создать аккаунт" : mode === "reset-password" ? "Отправить ссылку" : "Войти";
  if (el.emailRegisterButton) el.emailRegisterButton.textContent = mode === "sign-in" ? "Создать аккаунт" : "Назад ко входу";
  if (el.passwordResetButton) el.passwordResetButton.hidden = mode !== "sign-in";
  if (el.verificationEmail) el.verificationEmail.textContent = currentAuthUser?.email || "указанный адрес";
}

function startVerificationWatch() {
  stopVerificationWatch();
  if (!isPendingEmailAccount(currentAuthUser)) return;
  verificationPollTimer = window.setInterval(() => {
    if (document.visibilityState === "visible" && el.accountModal?.classList.contains("open")) void refreshAccountVerification({ silent: true });
  }, 5000);
}

function stopVerificationWatch() {
  window.clearInterval(verificationPollTimer);
  verificationPollTimer = null;
}

async function handleAuthUserChanged(user) {
  currentAuthUser = user;
  accountReady = true;
  renderAccountState();
  if (!user || !userGameRepository || user.isAnonymous) {
    accountGames = [];
    renderSidebarGames();
    return;
  }
  try {
    if (user && !user.isAnonymous && gameStarted()) {
      ensureSeatModel();
      const participant = currentParticipant();
      if (participant) {
        const identity = participantIdentity();
        const changed = participant.userId !== user.uid || participant.avatarUrl !== identity.avatarUrl;
        participant.userId = user.uid;
        participant.avatarUrl = identity.avatarUrl;
        if (!participant.name) participant.name = identity.name;
        if (changed) saveAutosavedGame({ type: "participant-linked", payload: { participantId: participant.id } });
      }
    }
    await userGameRepository.updateProfile(user);
    if (isDurableAccount(user)) {
      await loadAccountProfileData(user);
      await rememberCurrentGameNow({ unhide: true });
      await refreshAccountGames();
    }
  } catch (error) {
    logger.warn("Account profile update failed", { reason: error?.message });
  }
}

function renderAccountState() {
  if (!el.accountButton) return;
  const user = currentAuthUser;
  const registered = Boolean(user && !user.isAnonymous);
  const durable = isDurableAccount(user);
  const pending = isPendingEmailAccount(user);
  document.body.classList.toggle("guest-account", !registered);
  el.sidebarProfileButton?.setAttribute("aria-haspopup", durable ? "menu" : "dialog");
  el.accountLoading.hidden = accountReady;
  el.accountGuestView.hidden = !accountReady || (registered && !accountSignInInProgress);
  if (el.accountVerificationView) el.accountVerificationView.hidden = !accountReady || !pending || accountSignInInProgress;
  el.accountUserView.hidden = !accountReady || !durable || accountSignInInProgress;
  renderAccountAuthMode();
  el.accountButton.textContent = registered ? accountButtonLabel(user) : "Войти";
  el.accountButton.setAttribute("aria-label", registered ? `Аккаунт: ${accountButtonLabel(user)}` : "Войти или зарегистрироваться");
  if (el.sidebarProfileName) el.sidebarProfileName.textContent = registered ? accountButtonLabel(user) : "Войти";
  el.sidebarProfileButton?.setAttribute("aria-label", registered ? `\u041f\u0440\u043e\u0444\u0438\u043b\u044c: ${accountButtonLabel(user)}` : "\u0412\u043e\u0439\u0442\u0438");
  if (el.sidebarProfileHint) el.sidebarProfileHint.textContent = registered ? (user.email || "Аккаунт") : "";
  if (el.sidebarAvatar) el.sidebarAvatar.textContent = registered ? accountButtonLabel(user).slice(0, 1).toUpperCase() : "";
  if (el.profileSignOutButton) el.profileSignOutButton.hidden = !registered;
  if (!registered) {
    renderSidebarGames();
    return;
  }

  el.accountDisplayName.textContent = user.displayName || user.email?.split("@")[0] || "Пользователь";
  el.accountEmailLabel.textContent = user.email || "Аккаунт Google";
  if (user.photoURL) {
    el.accountAvatar.src = user.photoURL;
    el.accountAvatar.hidden = false;
  } else {
    el.accountAvatar.removeAttribute("src");
    el.accountAvatar.hidden = true;
  }
  el.myGamesSection.hidden = !durable;
  el.legacyImportSection.hidden = !durable || !legacyGameCandidates().some((candidate) => !accountGames.some((game) => game.gameId === candidate.gameId));
  if (durable) renderLegacyGameCandidates();
  renderSidebarGames();
}

function accountButtonLabel(user) {
  const label = String(user?.displayName || user?.email || "Аккаунт").trim();
  return label.length > 22 ? `${label.slice(0, 20)}…` : label;
}

function profilePreferencesFromState() {
  return {
    appearanceMode: state.appearanceMode === "dark" ? "dark" : "light",
    themeColor: state.themeColor,
    buttonTextColor: state.buttonTextColor,
    sidebarButtonColor: state.headerButtonColor,
    sidebarButtonTextColor: state.headerButtonTextColor,
    sidebarTextColor: state.headerTextColor,
    sidebarColor: state.headerColor,
    backgroundColor: state.backgroundColor,
    tableColor: state.tableColor,
    clothColor: state.clothColor,
    fieldTextColor: state.fieldTextColor,
    clothOpacity: state.clothOpacity,
    textBackdropColor: state.textBackdropColor,
    textBackdropOpacity: state.textBackdropOpacity,
    textBackdropShadow: state.textBackdropShadow,
    lineColor: state.lineColor,
  };
}

function loadLocalProfileData() {
  try {
    const preferences = restorePreDashboardInterfacePalette(JSON.parse(localStorage.getItem("preferans.profile.interface.v1") || "null"));
    if (preferences?.__restoredPreDashboard) {
      delete preferences.__restoredPreDashboard;
      localStorage.setItem("preferans.profile.interface.v1", JSON.stringify(preferences));
    }
    if (preferences) applyProfilePreferences(preferences);
    const conventions = JSON.parse(localStorage.getItem("preferans.profile.conventions.v1") || "[]");
    if (Array.isArray(conventions) && conventions.length) {
      const byName = new Map([...state.customConventions, ...conventions.map(normalizeConventionConfig)].map((item) => [item.name, item]));
      state.customConventions = [...byName.values()];
    }
  } catch (error) {
    logger.warn("Local profile restore failed", { reason: error?.message });
  }
}

function applyProfilePreferences(preferences) {
  if (!preferences) return;
  state.appearanceMode = preferences.appearanceMode === "dark" ? "dark" : "light";
  state.themeColor = preferences.themeColor || state.themeColor;
  state.buttonTextColor = preferences.buttonTextColor || state.buttonTextColor;
  state.headerButtonColor = preferences.sidebarButtonColor || state.headerButtonColor;
  state.headerButtonTextColor = preferences.sidebarButtonTextColor || state.headerButtonTextColor;
  state.headerTextColor = preferences.sidebarTextColor || state.headerTextColor;
  state.headerColor = preferences.sidebarColor || state.headerColor;
  state.backgroundColor = preferences.backgroundColor || state.backgroundColor;
  state.tableColor = preferences.tableColor || state.tableColor;
  state.clothColor = preferences.clothColor || state.clothColor;
  state.fieldTextColor = preferences.fieldTextColor || state.fieldTextColor;
  state.clothOpacity = normalizeClothOpacity(preferences.clothOpacity);
  state.textBackdropColor = preferences.textBackdropColor || state.textBackdropColor;
  state.textBackdropOpacity = normalizeTextBackdropOpacity(preferences.textBackdropOpacity);
  state.textBackdropShadow = preferences.textBackdropShadow === true;
  state.lineColor = preferences.lineColor || state.lineColor;
  syncControlsFromState();
  applyTheme();
  refresh();
}

async function loadAccountProfileData(user) {
  if (!userGameRepository || !isDurableAccount(user)) return;
  const [preferences, conventions, profile, results] = await Promise.all([
    userGameRepository.loadPreferences(user),
    userGameRepository.listConventions(user),
    userGameRepository.loadAccountProfile(user),
    userGameRepository.listCompletedResults(user),
  ]);
  const firstName = document.getElementById("accountFirstName");
  const lastName = document.getElementById("accountLastName");
  if (firstName) firstName.value = profile.firstName;
  if (lastName) lastName.value = profile.lastName;
  renderAccountStats(results);
  if (preferences) applyProfilePreferences(restorePreDashboardInterfacePalette(preferences));
  else await userGameRepository.savePreferences(user, profilePreferencesFromState());
  if (conventions.length) {
    const remote = conventions.map((item) => ({ ...normalizeConventionConfig(item.config), name: item.name, profileId: item.id }));
    const byName = new Map([...state.customConventions, ...remote].map((item) => [item.name, item]));
    state.customConventions = [...byName.values()];
  } else if (state.customConventions.length) {
    await Promise.all(state.customConventions.map((convention) => saveProfileConvention(convention, user)));
  }
  renderConventionOptions();
}

function restorePreDashboardInterfacePalette(preferences) {
  if (!preferences || preferences.appearanceMode === "dark") return preferences;
  const isDashboardDefault = [
    [preferences.themeColor, "#1890ff"],
    [preferences.buttonTextColor, "#ffffff"],
    [preferences.sidebarButtonColor, "#1890ff"],
    [preferences.sidebarButtonTextColor, "#ffffff"],
    [preferences.sidebarTextColor, "#23282f"],
    [preferences.sidebarColor, "#ffffff"],
    [preferences.backgroundColor, "#f0f2f5"],
  ].every(([actual, expected]) => !actual || actual.toLowerCase() === expected);
  if (!isDashboardDefault) return preferences;
  return {
    ...preferences,
    themeColor: "#2b313a",
    sidebarButtonColor: "#2b313a",
    backgroundColor: "#ffffff",
    __restoredPreDashboard: true,
  };
}

function aggregateResults(results) {
  return results.reduce((total, item) => ({ games: total.games + 1, net: total.net + Number(item.net || 0), wins: total.wins + Number(item.won), losses: total.losses + Number(item.lost), positive: total.positive + Number(item.positive), negative: total.negative + Number(item.negative), zero: total.zero + Number(item.zero), early: total.early + Number(item.finishedEarly) }), { games: 0, net: 0, wins: 0, losses: 0, positive: 0, negative: 0, zero: 0, early: 0 });
}

function renderAccountStats(results) {
  const container = document.getElementById("accountStatsSummary");
  const breakdown = document.getElementById("accountStatsBreakdown");
  if (!container || !breakdown) return;
  const total = aggregateResults(results);
  container.innerHTML = [["Партий", total.games], ["Общий итог", formatSigned(total.net)], ["Побед", total.wins], ["Поражений", total.losses], ["Плюсовых", total.positive], ["Минусовых", total.negative]].map(([label, value]) => `<div class="account-stat"><strong>${value}</strong><span>${label}</span></div>`).join("");
  const groups = new Map();
  results.forEach((item) => { const key = item.conventionStatsId || "custom:unknown"; if (!groups.has(key)) groups.set(key, []); groups.get(key).push(item); });
  breakdown.innerHTML = [...groups].map(([key, items]) => { const value = aggregateResults(items); const label = key === "standard:sochi" ? "Сочи" : key === "standard:piter" ? "Питер" : key === "standard:rostov" ? "Ростов" : "Своя конвенция"; return `<p><strong>${label}</strong>: ${value.games} партий, итог ${formatSigned(value.net)}, побед ${value.wins}, поражений ${value.losses}</p>`; }).join("");
}

async function saveAccountProfile(event) {
  event.preventDefault();
  if (!isDurableAccount(currentAuthUser) || !userGameRepository || !authService) return;
  const firstName = document.getElementById("accountFirstName").value.trim();
  const lastName = document.getElementById("accountLastName").value.trim();
  if (!firstName) { setAccountMessage("Укажите имя.", true); return; }
  await userGameRepository.saveAccountProfile(currentAuthUser, { firstName, lastName });
  currentAuthUser = await authService.updateCurrentProfile(firstName, lastName);
  renderAccountState();
  setAccountMessage("Профиль сохранён.");
}

document.getElementById("accountProfileForm")?.addEventListener("submit", saveAccountProfile);
document.getElementById("cancelAccountProfileButton")?.addEventListener("click", () => { if (isDurableAccount(currentAuthUser)) void loadAccountProfileData(currentAuthUser); });

function queueProfilePreferencesSave() {
  window.clearTimeout(profileSaveTimer);
  const preferences = profilePreferencesFromState();
  try { localStorage.setItem("preferans.profile.interface.v1", JSON.stringify(preferences)); } catch {}
  if (!userGameRepository || !isDurableAccount(currentAuthUser)) return;
  const user = currentAuthUser;
  profileSaveTimer = window.setTimeout(() => {
    if (currentAuthUser?.uid !== user.uid) return;
    void userGameRepository.savePreferences(user, preferences).catch((error) => logger.warn("Profile preferences save failed", { reason: error?.message }));
  }, 350);
}

function conventionProfileId(convention) {
  if (convention.profileId) return String(convention.profileId);
  const normalized = String(convention.name || "custom").toLowerCase().replace(/[^a-zа-яё0-9]+/gi, "-").replace(/^-|-$/g, "").slice(0, 36) || "custom";
  convention.profileId = `${normalized}-${Math.abs(hashString(convention.name || normalized)).toString(36)}`;
  return convention.profileId;
}

function hashString(value) {
  return [...String(value)].reduce((hash, char) => ((hash * 31) + char.charCodeAt(0)) | 0, 0);
}

async function saveProfileConvention(convention, user = currentAuthUser) {
  if (!userGameRepository || !isDurableAccount(user) || standardConventionNames().includes(convention.name)) return;
  await userGameRepository.saveConvention(user, {
    id: conventionProfileId(convention),
    name: convention.name,
    config: firestoreSafeValue(convention),
    updatedAt: Date.now(),
  });
}

function queueProfileConventionsSave() {
  try { localStorage.setItem("preferans.profile.conventions.v1", JSON.stringify(state.customConventions)); } catch {}
  if (!isDurableAccount(currentAuthUser)) return;
  state.customConventions.forEach((convention) => void saveProfileConvention(convention));
}

function setAccountUnavailable(message, { retry = false } = {}) {
  accountReady = false;
  currentAuthUser = null;
  if (el.accountLoading) {
    el.accountLoading.hidden = false;
    el.accountLoading.textContent = message;
  }
  if (el.retryAccountButton) el.retryAccountButton.hidden = !retry;
  renderAccountState();
}

function setAccountMessage(message, error = false) {
  if (!el.accountMessage) return;
  el.accountMessage.textContent = message || "";
  el.accountMessage.classList.toggle("is-error", Boolean(error));
}

function setAccountBusy(busy) {
  el.accountPage?.classList.toggle("is-busy", Boolean(busy));
  accountPanelElement()?.querySelectorAll("button, input").forEach((control) => {
    if (control === el.closeAccountButton) return;
    control.disabled = Boolean(busy);
  });
}

async function runAccountAction(action, successMessage = "") {
  if (!authService) {
    setAccountMessage("Firebase Auth недоступен. Локальная партия продолжает работать.", true);
    return null;
  }
  setAccountBusy(true);
  setAccountMessage("");
  try {
    const result = await action();
    if (successMessage) setAccountMessage(successMessage);
    return result;
  } catch (error) {
    logger.warn("Account action failed", { reason: error?.message, code: error?.code });
    setAccountMessage(authErrorMessage(error), true);
    return null;
  } finally {
    setAccountBusy(false);
  }
}

async function signInWithGoogleAccount() {
  accountSignInInProgress = true;
  const result = await runAccountAction(() => authService.signInWithGoogle());
  if (!result) { accountSignInInProgress = false; renderAccountState(); return; }
  await handleAuthUserChanged(result.user);
  finishSuccessfulSignIn("Аккаунт Google подключён. Партии доступны на этом устройстве.");
}

async function signInWithEmailAccount(event) {
  event?.preventDefault();
  const email = el.accountEmail.value.trim();
  const password = el.accountPassword.value;
  accountSignInInProgress = true;
  const result = await runAccountAction(() => authService.signInWithEmail(email, password));
  if (!result) { accountSignInInProgress = false; renderAccountState(); return; }
  el.accountPassword.value = "";
  await handleAuthUserChanged(result.user);
  if (isPendingEmailAccount(result.user)) {
    accountSignInInProgress = false;
    setAccountAuthMode("verify-email");
    startVerificationWatch();
    setAccountMessage("Подтвердите email, чтобы включить синхронизацию.");
    return;
  }
  finishSuccessfulSignIn("Вход выполнен.");
}

async function submitEmailAuth(event) {
  event.preventDefault();
  if (accountAuthMode === "sign-up") return registerEmailAccount();
  if (accountAuthMode === "reset-password") return resetAccountPassword();
  return signInWithEmailAccount(event);
}

function finishSuccessfulSignIn(message) {
  // The auth observer and the explicit sign-in handler may finish in either order.
  // Always leave the authentication dialog and restore the application view.
  accountSignInInProgress = false;
  renderAccountState();
  setOverlayOpen(el.accountModal, false);
  mountAccountPanel(el.accountPage);
  setAccountMessage("");
  showAppView(gameStarted() ? "game" : "home");
  notify({ type: "success", id: "account-signed-in", message });
  requestAnimationFrame(() => {
    setOverlayOpen(el.accountModal, false);
    showAppView(gameStarted() ? "game" : "home");
  });
}

async function registerEmailAccount() {
  const email = el.accountEmail.value.trim();
  const password = el.accountPassword.value;
  if (!el.accountEmail.reportValidity() || !el.accountPassword.reportValidity()) return;
  const result = await runAccountAction(() => authService.registerWithEmail(email, password));
  if (!result) return;
  el.accountPassword.value = "";
  await handleAuthUserChanged(result.user);
  setAccountAuthMode("verify-email");
  startVerificationWatch();
  setAccountMessage(result.verificationSent
    ? "Ссылка для подтверждения отправлена."
    : "Аккаунт создан, но письмо не удалось отправить. Нажмите «Отправить повторно».", !result.verificationSent);
}

async function resetAccountPassword() {
  const email = el.accountEmail.value.trim();
  if (!email) {
    el.accountEmail.focus();
    el.accountEmail.reportValidity();
    return;
  }
  const result = await runAccountAction(() => authService.resetPassword(email));
  if (result !== null) setAccountMessage("Ссылка для сброса пароля отправлена. Проверьте входящие и папку «Спам».");
}

async function resendAccountVerification() {
  if (Date.now() < verificationResendUntil) return;
  const result = await runAccountAction(() => authService.resendVerification());
  if (result) {
    verificationResendUntil = Date.now() + 60000;
    setAccountMessage("Новое письмо для подтверждения отправлено.");
    updateVerificationResendButton();
  }
}

function updateVerificationResendButton() {
  if (!el.resendVerificationButton) return;
  const seconds = Math.max(0, Math.ceil((verificationResendUntil - Date.now()) / 1000));
  el.resendVerificationButton.disabled = seconds > 0;
  el.resendVerificationButton.textContent = seconds > 0 ? `Отправить повторно через ${seconds} с` : "Отправить повторно";
  if (seconds > 0) window.setTimeout(updateVerificationResendButton, 1000);
}

async function refreshAccountVerification({ silent = false } = {}) {
  const user = await runAccountAction(() => authService.refreshUser());
  if (!user) return;
  await handleAuthUserChanged(user);
  if (isDurableAccount(user)) {
    stopVerificationWatch();
    finishSuccessfulSignIn("Email подтверждён. Синхронизация включена.");
  } else if (!silent) {
    setAccountMessage("Подтверждение пока не получено.", true);
  }
}

async function signOutAccount() {
  const result = await runAccountAction(() => authService.signOutAccount());
  if (result === null) return;
  currentAuthUser = null;
  accountGames = [];
  renderAccountState();
  closeAccountModal();
  notify({
    type: "warning",
    id: "account-signed-out",
    message: "Вы вышли из аккаунта. Игра продолжает сохраняться локально."
  });
}

async function deleteAccount() {
  closeAccountModal();
  const confirmed = await requestAppConfirmation({
    title: "Удалить аккаунт?",
    message: "Профиль и список «Мои партии» будут удалены. Сами общие партии останутся доступны по секретным ссылкам.",
    confirmLabel: "Удалить",
    danger: true,
  });
  if (!confirmed || !currentAuthUser || currentAuthUser.isAnonymous) return;
  const deletingUser = currentAuthUser;
  try {
    await userGameRepository?.deleteUserIndex(deletingUser);
    await authService.deleteCurrentAccount();
    currentAuthUser = null;
    accountGames = [];
    renderAccountState();
    showMessage("Аккаунт удалён. Локальная игра сохранена.");
  } catch (error) {
    logger.warn("Account deletion failed", { reason: error?.message });
    openAccountModal();
    setAccountMessage(authErrorMessage(error), true);
  }
}

async function refreshAccountGames() {
  if (!userGameRepository || !isDurableAccount(currentAuthUser)) return;
  el.myGamesEmpty.textContent = "Загружаем партии…";
  el.myGamesEmpty.hidden = false;
  try {
    accountGames = await userGameRepository.listGames(currentAuthUser);
    renderAccountGames();
    renderSidebarGames();
    renderLegacyGameCandidates();
  } catch (error) {
    el.myGamesEmpty.textContent = "Не удалось загрузить список партий.";
    logger.warn("Account games load failed", { reason: error?.message });
  }
}

function renderAccountGames() {
  el.myGamesList.innerHTML = accountGames.map((game) => `
    <li class="my-game-item">
      <button class="my-game-open" type="button" data-open-account-game="${escapeHtml(game.gameId)}">
        <strong>${escapeHtml(gameTitleFromSummary(game))}</strong>
        <span>${escapeHtml(game.convention)} · Пуля до ${format(game.poolTarget)}</span>
        <small>${game.players.length} игрока · ${game.lifecycleStatus === "completed" ? "Завершена" : "В процессе"}${game.lastOpenedAt ? ` · ${formatAccountDate(game.lastOpenedAt)}` : ""}</small>
      </button>
      <button class="my-game-forget icon-button" type="button" data-forget-account-game="${escapeHtml(game.gameId)}" aria-label="Скрыть партию">×</button>
    </li>
  `).join("");
  el.myGamesEmpty.textContent = "Сохранённых партий пока нет.";
  el.myGamesEmpty.hidden = accountGames.length > 0;
}

async function handleAccountGameAction(event) {
  const openButton = event.target.closest("[data-open-account-game]");
  if (openButton) {
    const gameId = normalizeGameId(openButton.dataset.openAccountGame);
    if (!gameId) return;
    await switchToGame(gameId);
    return;
  }
  const forgetButton = event.target.closest("[data-forget-account-game]");
  if (!forgetButton || !isDurableAccount(currentAuthUser)) return;
  const gameId = normalizeGameId(forgetButton.dataset.forgetAccountGame);
  if (!gameId) return;
  await hideAccountGame(gameId);
}

function legacyGameCandidates() {
  try {
    return discoverLocalGameSummaries(localStorage, {
      sharedPrefix: SHARED_AUTOSAVE_PREFIX,
      primaryKeys: [AUTOSAVE_KEY, PRIMARY_AUTOSAVE_BACKUP_KEY],
    });
  } catch (error) {
    logger.warn("Local account game discovery failed", { reason: error?.message });
    return [];
  }
}

function renderLegacyGameCandidates() {
  if (!isDurableAccount(currentAuthUser)) return;
  const known = new Set(accountGames.map((game) => game.gameId));
  const candidates = legacyGameCandidates().filter((game) => !known.has(game.gameId));
  el.legacyImportSection.hidden = candidates.length === 0;
  el.legacyGamesList.innerHTML = candidates.map((game) => `
    <label class="legacy-game-option">
      <input type="checkbox" value="${escapeHtml(game.gameId)}">
      <span><strong>${escapeHtml(game.convention)}</strong><small>${escapeHtml(game.players.join(" · ") || "Партия")}</small></span>
    </label>
  `).join("");
}

async function importSelectedLegacyGames() {
  if (!userGameRepository || !isDurableAccount(currentAuthUser)) return;
  const selected = new Set([...el.legacyGamesList.querySelectorAll('input[type="checkbox"]:checked')].map((input) => input.value));
  if (!selected.size) {
    setAccountMessage("Отметьте хотя бы одну партию.", true);
    return;
  }
  const candidates = legacyGameCandidates().filter((game) => selected.has(game.gameId));
  const result = await runAccountAction(() => Promise.all(candidates.map((game) => userGameRepository.rememberGame(currentAuthUser, game))));
  if (!result) return;
  setAccountMessage(`Добавлено партий: ${candidates.length}.`);
  await refreshAccountGames();
}

function queueRememberCurrentGame() {
  window.clearTimeout(rememberGameTimer);
  if (!gameStarted() || !isDurableAccount(currentAuthUser) || !userGameRepository) return;
  const accountUser = currentAuthUser;
  rememberGameTimer = window.setTimeout(() => {
    if (currentAuthUser?.uid !== accountUser.uid) return;
    const unhide = shouldUnhideCurrentGame;
    void rememberCurrentGameNow({ unhide, user: accountUser }).catch((error) => {
      logger.warn("Account game index update failed", { reason: error?.message });
    });
  }, 500);
}

function upsertAccountGameOptimistically(summary) {
  if (!summary) return null;
  const item = { ...summary, lastOpenedAt: Date.now(), hiddenAt: 0 };
  accountGames = [item, ...accountGames.filter((game) => game.gameId !== item.gameId)];
  renderSidebarGames();
  renderAccountGames();
  return item;
}

async function loadCompletedResults() {
  if (!userGameRepository || !isDurableAccount(currentAuthUser)) return [];
  const results = await userGameRepository.listCompletedResults(currentAuthUser);
  renderAccountStats(results);
  return results;
}

async function rememberCurrentGameNow({ unhide = false, user = currentAuthUser } = {}) {
  if (!gameStarted() || !isDurableAccount(user)) return false;
  const summary = currentAccountGameSummary();
  if (!summary) return false;
  upsertAccountGameOptimistically(summary);
  if (!userGameRepository) return true;
  await userGameRepository.rememberGame(user, summary, { unhide });
  if (unhide) shouldUnhideCurrentGame = false;
  return true;
}
function currentAccountGameSummary() {
  const gameId = normalizeGameId(state.gameId);
  if (!gameId) return null;
  ensureSeatModel();
  const ownSeat = participantSeat(state.seatAssignments, localParticipantId());
  return {
    gameId,
    gameTitle: String(state.gameTitle || "").trim() || undefined,
    convention: state.convention,
    players: state.players.map(String),
    poolTarget: Number(state.poolTarget || 0),
    revision: Number(syncCoordinator?.currentSnapshot()?.revision || restoredSyncMetadata?.revision || 0),
    updatedAt: Number(state.remoteUpdatedAt || Date.now()),
    lifecycleStatus: state.lifecycleStatus === "completed" ? "completed" : "active",
    completedAt: state.lifecycleStatus === "completed" ? Number(state.completedAt || 0) || null : null,
    participantId: localParticipantId(),
    seatId: ownSeat?.seatId,
  };
}

function formatAccountDate(timestamp) {
  return new Date(timestamp).toLocaleDateString("ru-RU", { day: "2-digit", month: "2-digit", year: "numeric" });
}

function authErrorMessage(error) {
  const code = String(error?.code || "");
  const messages = {
    "auth/invalid-credential": "Неверный email или пароль.",
    "auth/wrong-password": "Неверный email или пароль.",
    "auth/user-not-found": "Неверный email или пароль.",
    "auth/email-already-in-use": "Этот email уже зарегистрирован. Используйте кнопку «Войти».",
    "auth/credential-already-in-use": "Этот аккаунт уже существует. Выполните вход вместо регистрации.",
    "auth/weak-password": "Пароль не соответствует требованиям безопасности.",
    "auth/invalid-email": "Проверьте адрес электронной почты.",
    "auth/popup-closed-by-user": "Окно Google было закрыто до завершения входа.",
    "auth/popup-blocked": "Браузер заблокировал окно Google. Разрешите всплывающие окна и повторите.",
    "auth/network-request-failed": "Нет связи с Firebase. Проверьте подключение к сети.",
    "auth/requires-recent-login": "Для этого действия нужно выйти и войти в аккаунт заново.",
    "auth/too-many-requests": "Слишком много попыток. Подождите и повторите позже.",
  };
  return messages[code] || error?.message || "Не удалось выполнить действие с аккаунтом.";
}

async function retryAccountConnection() {
  if (el.retryAccountButton) el.retryAccountButton.hidden = true;
  if (el.accountLoading) {
    el.accountLoading.hidden = false;
    el.accountLoading.textContent = "Повторно подключаем вход…";
  }
  sessionStorage.removeItem("preferans.test.remote-disabled");
  await setupRemoteSync();
}
async function setupRemoteSync() {
  const params = new URLSearchParams(window.location.search);
  const useFirebaseEmulator = params.has("emulator");
  const remoteTestKey = "preferans.test.remote-disabled";
  if (params.has("no-remote")) sessionStorage.setItem(remoteTestKey, "1");
  else sessionStorage.removeItem(remoteTestKey);
  const hasInjectedCompat = Boolean(window.firebase?.initializeApp && window.firebase?.firestore);
  const automatedLocalRun = navigator.webdriver && !params.has("remote") && !useFirebaseEmulator && !hasInjectedCompat;
  if (!hasInjectedCompat && (automatedLocalRun || window.__PREFERANS_DISABLE_REMOTE__ || sessionStorage.getItem(remoteTestKey) === "1")) {
    setAccountUnavailable("Вход отключён в этом тестовом режиме.");
    return;
  }
  const config = window.FIREBASE_CONFIG;
  const hasConfig = config && config.apiKey && !String(config.apiKey).includes("YOUR_");
  if (!hasConfig) {
    setAccountUnavailable("Firebase не настроен.");
    return;
  }
  try {
    // Playwright injects a compat-shaped fake. Production uses the modular SDK
    // so Firebase is part of the Vite dependency graph and can be type-checked.
    if (window.firebase?.initializeApp && window.firebase?.firestore) {
      if (!window.firebase.apps.length) window.firebase.initializeApp(config);
      remoteDb = window.firebase.firestore();
      remoteDb.settings({ ignoreUndefinedProperties: true, experimentalAutoDetectLongPolling: true, merge: true });
      setAccountUnavailable("Вход недоступен в режиме совместимости.");
    } else {
      authService = new AuthService(config, { emulator: useFirebaseEmulator });
      currentAuthUser = await authService.start((user) => {
        void handleAuthUserChanged(user);
      });
      userGameRepository = new UserGameRepository({ config, emulator: useFirebaseEmulator });
      remoteRepository = new FirestoreGameRepository({
        config,
        emulator: useFirebaseEmulator,
        normalizeLegacyState: (value) => normalizeState(value || {}),
      });
    }
    remoteAvailable = true;
    if (el.retryAccountButton) el.retryAccountButton.hidden = true;
    accountReady = Boolean(authService);
    renderAccountState();
    if (currentAuthUser) await handleAuthUserChanged(currentAuthUser);
  } catch (error) {
    remoteAvailable = false;
    authService?.stop?.();
    authService = null;
    userGameRepository = null;
    remoteDb = null;
    remoteRepository = null;
    accountReady = false;
    const detail = useFirebaseEmulator && error?.message ? ` Причина: ${error.message}` : "";
    setAccountUnavailable(`Не удалось подключить вход. Локальная игра продолжает работать.${detail}`, { retry: true });
    logger.error("Firebase initialization failed", { reason: error?.message });
  }
}

function normalizeGameId(value) {
  const id = String(value || "").trim();
  return /^[A-Za-z0-9_-]{16,64}$/.test(id) ? id : null;
}

function getUrlGameId() {
  const params = new URLSearchParams(window.location.search);
  return normalizeGameId(params.get("game") || params.get("g") || window.location.hash.slice(1));
}

function generateGameToken() {
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

function setGameUrl(gameId) {
  if (!gameId || !window.history?.replaceState) return;
  const url = new URL("game/", APP_ROOT_URL);
  preserveRuntimeUrlParams(url);
  url.searchParams.set("game", gameId);
  window.history.replaceState({ ...(window.history.state || {}) }, "", url);
  uiBackGuardUrl = window.location.href;
}

function clearGameUrl() {
  if (!window.history?.replaceState) return;
  const url = new URL(APP_ROOT_URL);
  preserveRuntimeUrlParams(url);
  window.history.replaceState({ ...(window.history.state || {}) }, "", (url.pathname + url.search + url.hash) || ".");
  uiBackGuardUrl = window.location.href;
}

function preserveRuntimeUrlParams(url) {
  const currentParams = new URLSearchParams(window.location.search);
  if (currentParams.has("emulator")) {
    url.searchParams.set("emulator", currentParams.get("emulator") || "1");
  }
}

function remoteGameRef(gameId = state.gameId) {
  return remoteDb && gameId ? remoteDb.collection("games").doc(gameId) : null;
}

function detachRemoteGame() {
  modularSyncGeneration += 1;
  syncCoordinator?.stop();
  syncCoordinator = null;
  if (typeof remoteUnsubscribe === "function") remoteUnsubscribe();
  remoteUnsubscribe = null;
}

function subscribeRemoteGame(gameId = state.gameId) {
  if (!remoteAvailable || !gameId) return;
  if (remoteRepository) {
    void startModularSync(gameId, true);
    return;
  }
  if (!remoteDb) return;
  detachRemoteGame();
  remoteUnsubscribe = remoteGameRef(gameId).onSnapshot((snapshot) => {
    if (!snapshot.exists) return;
    const remoteState = remoteStateFromSnapshot(snapshot.data() || {});
    if (!remoteState) return;
    const normalized = normalizeState(remoteState);
    const remoteUpdatedAt = Number(normalized.remoteUpdatedAt || 0);
    const localUpdatedAt = Number(state.remoteUpdatedAt || 0);
    if (remoteUpdatedAt && remoteUpdatedAt === localUpdatedAt) return;
    if (localUpdatedAt && localUpdatedAt > remoteUpdatedAt) {
      // A failed Firestore write must not let an older server snapshot erase a
      // newer autosave after reload. Keep the local game and retry its upload.
      queueRemoteSave();
      return;
    }
    applyingRemoteState = true;
    applyRemoteGameState(remoteState, gameId);
    applyingRemoteState = false;
  }, (error) => {
    console.warn("Remote game subscription failed", error);
    showMessage("Не удалось подключиться к общей игре.");
  });
}

async function loadRemoteGame(gameId) {
  if (!remoteAvailable || (!remoteDb && !remoteRepository)) {
    showMessage("Firebase не подключён. Проверьте firebase-config.js и подключение к сети.");
    return false;
  }
  if (remoteRepository) {
    return startModularSync(gameId, false);
  }
  try {
    const snapshot = await loadRemoteSnapshotWithRetry(gameId);
    if (!snapshot.exists) {
      showMessage("Игра по ссылке не найдена. Возможно, ссылка создана до подключения Firebase.");
      return false;
    }
    const remoteStateValue = remoteStateFromSnapshot(snapshot.data() || {});
    if (!remoteStateValue) {
      showMessage("Игра по ссылке повреждена или сохранена в старом формате.");
      return false;
    }
    setGameUrl(gameId);
    applyingRemoteState = true;
    applyRemoteGameState(remoteStateValue, gameId);
    applyingRemoteState = false;
    subscribeRemoteGame(gameId);
    return true;
  } catch (error) {
    console.warn("Remote game load failed", error);
    showMessage("Не удалось загрузить игру по ссылке. Проверьте Firestore и правила доступа.");
    return false;
  }
}

async function loadRemoteSnapshotWithRetry(gameId, attempts = 3) {
  let lastError = null;
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    try {
      return await remoteGameRef(gameId).get();
    } catch (error) {
      lastError = error;
      if (attempt + 1 < attempts) {
        await new Promise((resolve) => window.setTimeout(resolve, 300 * (2 ** attempt)));
      }
    }
  }
  throw lastError || new Error("Remote game load failed");
}

function remoteGameState() {
  const snapshot = cloneState();
  const keys = [
    "gameTitle",
    "convention",
    "poolTarget",
    "initialPoolTarget",
    "raspassLevel",
    "scoreCountingMode",
    "scoresCalculated",
    "poolClosingMode",
    "players",
    "pool",
    "mountain",
    "whists",
    "scoreLog",
    "lastScoreDelta",
    "lastChanged",
    "history",
    "customConventions",
    "gameId",
    "remoteUpdatedAt",
    "lifecycleStatus",
    "completedAt",
    "seatModelVersion",
    "seats",
    "participants",
    "seatAssignments",
    "creatorParticipantId",
    "scoringRecordCount",
    "conventionStatsId",
  ];
  return keys.reduce((result, key) => {
    result[key] = snapshot[key];
    return result;
  }, {});
}

function localUiState() {
  return {
    themeColor: state.themeColor,
    buttonTextColor: state.buttonTextColor,
    headerButtonColor: state.headerButtonColor,
    headerButtonTextColor: state.headerButtonTextColor,
    headerTextColor: state.headerTextColor,
    headerColor: state.headerColor,
    backgroundColor: state.backgroundColor,
    tableColor: state.tableColor,
    clothColor: state.clothColor,
    fieldTextColor: state.fieldTextColor,
    clothOpacity: state.clothOpacity,
    textBackdropColor: state.textBackdropColor,
    textBackdropOpacity: state.textBackdropOpacity,
    textBackdropShadow: state.textBackdropShadow,
    lineColor: state.lineColor,
    appearanceMode: state.appearanceMode,
  };
}

function applyRemoteGameState(remoteState, gameId) {
  const localUi = localUiState();
  const normalized = normalizeState(remoteState);
  Object.assign(state, normalized, localUi, { gameId });
  document.body.classList.add("game-started");
  document.body.classList.toggle("game-completed", state.lifecycleStatus === "completed");
  restoreState(state);
  // A background snapshot must refresh the game without navigating away from
  // an account/settings page that the user is currently reading.
  if (activeAppView !== "account" && activeAppView !== "settings") showAppView("game");
  queueRememberCurrentGame();
}

function remoteStateFromSnapshot(data) {
  if (typeof data.stateJson === "string") {
    try {
      return JSON.parse(data.stateJson);
    } catch (error) {
      console.warn("Remote game state JSON parse failed", error);
      return null;
    }
  }
  return data.state || null;
}
function queueRemoteSave() {
  if (!remoteAvailable || (!remoteDb && !remoteRepository) || !state.gameId) return;
  window.clearTimeout(remoteSaveTimer);
  remoteSaveTimer = window.setTimeout(saveRemoteGame, 150);
}

async function saveRemoteGame(options = {}) {
  const forceCreate = options?.forceCreate === true;
  if (remoteRepository) {
    const hadCoordinator = Boolean(syncCoordinator && syncCoordinator.currentSnapshot().gameId === state.gameId);
    if (!hadCoordinator) {
      const started = await startModularSync(state.gameId, true);
      if (!started) return;
      // startModularSync creates and commits revision 1 when the document is
      // absent. Do not immediately append a second empty game-created event.
      if (forceCreate) return;
    }
    if (!syncCoordinator) return;
    const after = remoteGameState();
    const before = lastStagedRemoteState || after;
    // A freshly created game must establish its Firestore document even when
    // the coordinator was bootstrapped from the identical local snapshot.
    if (canonicalJson(before) === canonicalJson(after) && !forceCreate && pendingRemoteCommand?.type !== "game-created") return;
    lastStagedRemoteState = cloneStateValue(after);
    const command = forceCreate ? { type: "game-created", payload: {} } : pendingRemoteCommand;
    pendingRemoteCommand = { type: "settings-changed", payload: {} };
    try {
      await syncCoordinator.stage(command, before, after);
    } catch (error) {
      logger.warn("Remote event staging failed", { reason: error?.message });
      showMessage(remoteSaveErrorMessage(error));
    }
    return;
  }
  const ref = remoteGameRef();
  if (!ref) return;
  try {
    await ref.set({
      stateJson: JSON.stringify(firestoreSafeValue(remoteGameState())),
      stateFormat: "json-v1",
      updatedAt: window.firebase.firestore.FieldValue.serverTimestamp(),
      clientUpdatedAt: Number(state.remoteUpdatedAt) || Date.now(),
    }, { merge: true });
    subscribeRemoteGame(state.gameId);
  } catch (error) {
    console.warn("Remote game save failed", error);
    showMessage(remoteSaveErrorMessage(error));
  }
}

async function startModularSync(gameId, preferLocal) {
  if (modularSyncStartPromise && modularSyncStartGameId === gameId) return modularSyncStartPromise;
  if (syncCoordinator && syncCoordinator.currentSnapshot().gameId === gameId) return true;
  detachRemoteGame();
  modularSyncStartGameId = gameId;
  const generation = modularSyncGeneration;
  const task = startModularSyncInternal(gameId, preferLocal, generation);
  modularSyncStartPromise = task;
  try {
    return await task;
  } finally {
    if (modularSyncStartPromise === task) {
      modularSyncStartPromise = null;
      modularSyncStartGameId = null;
    }
  }
}

async function startModularSyncInternal(gameId, preferLocal, generation = modularSyncGeneration) {
  if (!remoteRepository || !gameId) return false;
  const localState = remoteGameState();
  let remote = null;
  try {
    remote = await remoteRepository.load(gameId);
  } catch (error) {
    logger.warn("Remote game load failed", { reason: error?.message });
    if (!preferLocal) {
      showMessage("Не удалось загрузить игру по ссылке. Проверьте Firestore и правила доступа.");
      return false;
    }
  }

  if (generation !== modularSyncGeneration) return false;

  if (!remote && !preferLocal) {
    showMessage("Игра по ссылке не найдена. Возможно, ссылка устарела или партия скрыта владельцем.");
    return false;
  }

  const pending = restoredSyncMetadata?.pendingEvents || [];
  const localRevision = Number(restoredSyncMetadata?.revision || 0);
  const localUpdatedAt = Number(localState.remoteUpdatedAt || 0);
  const remoteUpdatedAt = Number(remote?.updatedAt || 0);
  const localRecoveryIsNewer = Boolean(remote && remote.revision === 0 && preferLocal && !pending.length
    && localUpdatedAt > remoteUpdatedAt);
  const mustKeepLocal = !remote || pending.length > 0 || localRecoveryIsNewer;
  let initial = remote;
  if (mustKeepLocal) {
    initial = {
      schemaVersion: GAME_SCHEMA_VERSION,
      gameId,
      revision: localRevision,
      state: localState,
      stateHash: await hashValue(localState),
      updatedAt: Number(localState.remoteUpdatedAt || Date.now()),
      lifecycleStatus: localState.lifecycleStatus === "completed" ? "completed" : "active",
      completedAt: localState.lifecycleStatus === "completed" ? Number(localState.completedAt || 0) || null : null,
    };
  }
  if (remote && !mustKeepLocal) {
    applyingRemoteState = true;
    applyRemoteGameState(remote.state, gameId);
    applyingRemoteState = false;
  }
  const coordinatorInitial = remote && localRecoveryIsNewer ? remote : initial;
  lastStagedRemoteState = cloneStateValue(localRecoveryIsNewer ? localState : coordinatorInitial.state);
  syncCoordinator = new SyncCoordinator({
    gameId,
    clientId: syncClientId(),
    initialSnapshot: coordinatorInitial,
    repository: remoteRepository,
    pendingEvents: pending,
    onRemoteState: (remoteState, snapshot) => {
      applyingRemoteState = true;
      applyRemoteGameState(remoteState, gameId);
      applyingRemoteState = false;
      restoredSyncMetadata = { revision: snapshot.revision, stateHash: snapshot.stateHash, pendingEvents: syncCoordinator?.pendingEvents() || [] };
      lastStagedRemoteState = cloneStateValue(remoteState);
      queueVersionedLocalSave();
    },
    onPendingChange: (events, snapshot) => {
      restoredSyncMetadata = { revision: snapshot.revision, stateHash: snapshot.stateHash, pendingEvents: events };
      queueVersionedLocalSave();
    },
    onStatus: (status, error) => {
      document.documentElement.dataset.syncStatus = status;
      updateSyncStatus(status);
      if (status === "conflict") showMessage("Конфликт синхронизации: удалённая партия изменилась. Локальная запись сохранена и не была затёрта.");
      logger.debug("Sync status changed", { status, reason: error?.message });
    },
  });
  syncCoordinator.start();

  if (!remote) {
    await syncCoordinator.stage({ type: "game-created", payload: {} }, localState, localState);
  } else if (localRecoveryIsNewer) {
    await syncCoordinator.stage({
      type: "state-migrated",
      payload: { source: remote.revision === 0 ? "json-v1" : "local-recovery" },
    }, remote.state, localState);
  }
  setGameUrl(gameId);
  return true;
}

function updateSyncStatus(status) {
  if (!el.syncStatus) return;
  const labels = {
    idle: "",
    saving: "Сохраняется…",
    synced: "Синхронизировано",
    offline: "Офлайн · сохранено локально",
    conflict: "Конфликт · локальная копия сохранена",
  };
  el.syncStatus.textContent = labels[status] || "";
  el.syncStatus.dataset.status = status;
  el.syncStatus.hidden = !labels[status];
}

function syncClientId() {
  const key = "preferans.sync.client.v1";
  let value = localStorage.getItem(key);
  if (!value) {
    value = crypto.randomUUID();
    localStorage.setItem(key, value);
  }
  return value;
}

function cloneStateValue(value) {
  return JSON.parse(JSON.stringify(value));
}

function firestoreSafeValue(value) {
  if (value === undefined || typeof value === "function" || typeof value === "symbol") return null;
  if (value === null || typeof value === "string" || typeof value === "boolean") return value;
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (Array.isArray(value)) return value.map(firestoreSafeValue);
  if (typeof value === "object") {
    const output = {};
    Object.entries(value).forEach(([key, entry]) => {
      if (entry === undefined || typeof entry === "function" || typeof entry === "symbol") return;
      output[key] = firestoreSafeValue(entry);
    });
    return output;
  }
  return null;
}

function remoteSaveErrorMessage(error) {
  const code = String(error?.code || "").toLowerCase();
  const message = String(error?.message || "");
  const suffix = code ? ` (${code})` : "";
  if (code.includes("permission-denied") || message.includes("Missing or insufficient permissions")) {
    return `Firestore запретил запись${suffix}. Проверьте и опубликуйте правила Firestore.`;
  }
  if (code.includes("unavailable") || code.includes("deadline-exceeded") || code.includes("network")) {
    return `Не удалось сохранить общую игру${suffix}: нет соединения с Firestore.`;
  }
  if (code.includes("invalid-argument") || message.includes("Unsupported field value")) {
    const detail = message ? ` ${message.slice(0, 140)}` : "";
    return `Не удалось сохранить общую игру${suffix}: Firestore отклонил данные партии.${detail}`;
  }
  return `Не удалось сохранить общую игру${suffix}. Проверьте Firestore, правила доступа и firebase-config.js.`;
}

function currentGameUrl() {
  if (!state.gameId) return window.location.href;
  const url = window.location.protocol === "file:"
    ? new URL("game/", "https://preferans-score.online/")
    : new URL("game/", APP_ROOT_URL);
  url.searchParams.set("game", state.gameId);
  return url.href;
}

function closeShareQrOnOutsideClick(event) {
  if (!el.shareQrPopover || el.shareQrPopover.hidden) return;
  const target = event.target;
  if (el.shareQrPopover.contains(target) || el.floatingShareButton?.contains(target)) return;
  hideShareQrPopover();
}

function hideShareQrPopover() {
  if (el.shareQrPopover) el.shareQrPopover.hidden = true;
}

function showShareQrPopover(url) {
  if (!el.shareQrPopover || !el.shareQrCode) return;
  el.shareQrCode.innerHTML = "";
  try {
    if (window.QrCreator?.render) {
      QrCreator.render({
        text: url,
        radius: 0,
        ecLevel: "M",
        fill: "#111827",
        background: "#ffffff",
        size: 280,
      }, el.shareQrCode);
      el.shareQrCode.querySelector("canvas, svg")?.classList.add("share-qr-svg");
    } else {
      el.shareQrCode.appendChild(createQrSvg(url));
    }
  } catch (error) {
    const note = document.createElement("p");
    note.className = "share-qr-error";
    note.textContent = error?.message === "QR input is too long" ? "QR не удалось построить: ссылка слишком длинная." : "QR не удалось построить.";
    el.shareQrCode.appendChild(note);
  }
  el.shareQrPopover.hidden = false;
}

function createQrSvg(value) {
  const matrix = createQrMatrix(value);
  const quiet = 4;
  const moduleSize = 10;
  const pixelSize = (matrix.length + quiet * 2) * moduleSize;
  let path = "";
  matrix.forEach((row, y) => {
    row.forEach((dark, x) => {
      if (!dark) return;
      const px = (x + quiet) * moduleSize;
      const py = (y + quiet) * moduleSize;
      path += `M${px} ${py}h${moduleSize}v${moduleSize}h-${moduleSize}z`;
    });
  });
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", `0 0 ${pixelSize} ${pixelSize}`);
  svg.setAttribute("width", "280");
  svg.setAttribute("height", "280");
  svg.setAttribute("role", "img");
  svg.setAttribute("aria-label", "QR-код ссылки игры");
  svg.classList.add("share-qr-svg");
  svg.appendChild(node("rect", { x: 0, y: 0, width: pixelSize, height: pixelSize, class: "share-qr-bg" }));
  svg.appendChild(node("path", { d: path, class: "share-qr-modules" }));
  return svg;
}

function createQrMatrix(value) {
  const bytes = Array.from(new TextEncoder().encode(value));
  const version = bytes.length <= 78 ? 4 : 5;
  const size = 21 + (version - 1) * 4;
  const dataCodewords = version === 4 ? 80 : 108;
  const eccCodewords = version === 4 ? 20 : 26;
  const alignment = version === 4 ? 26 : 30;
  if (bytes.length > 106) throw new Error("QR input is too long");
  const bits = [];
  const pushBits = (number, length) => {
    for (let i = length - 1; i >= 0; i -= 1) bits.push(((number >>> i) & 1) === 1);
  };
  pushBits(0b0100, 4);
  pushBits(bytes.length, 8);
  bytes.forEach((byte) => pushBits(byte, 8));
  const capacityBits = dataCodewords * 8;
  pushBits(0, Math.min(4, capacityBits - bits.length));
  while (bits.length % 8) bits.push(false);
  const data = [];
  for (let i = 0; i < bits.length; i += 8) {
    let byte = 0;
    for (let j = 0; j < 8; j += 1) byte = (byte << 1) | (bits[i + j] ? 1 : 0);
    data.push(byte);
  }
  for (let pad = 0; data.length < dataCodewords; pad += 1) data.push(pad % 2 === 0 ? 0xec : 0x11);
  const codewords = data.concat(qrReedSolomon(data, eccCodewords));
  const matrix = Array.from({ length: size }, () => Array(size).fill(false));
  const reserved = Array.from({ length: size }, () => Array(size).fill(false));
  const set = (row, col, dark, reserve = true) => {
    if (row < 0 || col < 0 || row >= size || col >= size) return;
    matrix[row][col] = Boolean(dark);
    if (reserve) reserved[row][col] = true;
  };
  const drawFinder = (row, col) => {
    for (let y = -1; y <= 7; y += 1) {
      for (let x = -1; x <= 7; x += 1) {
        const r = row + y;
        const c = col + x;
        const inFinder = x >= 0 && x <= 6 && y >= 0 && y <= 6;
        const dark = inFinder && (x === 0 || x === 6 || y === 0 || y === 6 || (x >= 2 && x <= 4 && y >= 2 && y <= 4));
        set(r, c, dark);
      }
    }
  };
  drawFinder(0, 0);
  drawFinder(0, size - 7);
  drawFinder(size - 7, 0);
  for (let i = 8; i < size - 8; i += 1) {
    set(6, i, i % 2 === 0);
    set(i, 6, i % 2 === 0);
  }
  drawAlignment(alignment, alignment, set);
  reserveFormatAreas(size, set);
  set(size - 8, 8, true);
  const dataBits = [];
  codewords.forEach((byte) => pushCodewordBits(byte, dataBits));
  let bitIndex = 0;
  let upward = true;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right -= 1;
    for (let vert = 0; vert < size; vert += 1) {
      const row = upward ? size - 1 - vert : vert;
      for (let offset = 0; offset < 2; offset += 1) {
        const col = right - offset;
        if (reserved[row][col]) continue;
        let dark = bitIndex < dataBits.length ? dataBits[bitIndex] : false;
        bitIndex += 1;
        if ((row + col) % 2 === 0) dark = !dark;
        set(row, col, dark, false);
      }
    }
    upward = !upward;
  }
  drawFormatBits(size, 1, 0, set);
  return matrix;
}

function drawAlignment(row, col, set) {
  for (let y = -2; y <= 2; y += 1) {
    for (let x = -2; x <= 2; x += 1) {
      set(row + y, col + x, Math.max(Math.abs(x), Math.abs(y)) !== 1);
    }
  }
}

function reserveFormatAreas(size, set) {
  for (let i = 0; i < 9; i += 1) {
    if (i !== 6) {
      set(8, i, false);
      set(i, 8, false);
    }
  }
  for (let i = 0; i < 8; i += 1) {
    set(size - 1 - i, 8, false);
    set(8, size - 1 - i, false);
  }
}

function drawFormatBits(size, errorLevelBits, mask, set) {
  const bits = qrFormatBits((errorLevelBits << 3) | mask);
  const bit = (i) => ((bits >>> i) & 1) !== 0;
  for (let i = 0; i <= 5; i += 1) set(8, i, bit(i));
  set(8, 7, bit(6));
  set(8, 8, bit(7));
  set(7, 8, bit(8));
  for (let i = 9; i < 15; i += 1) set(14 - i, 8, bit(i));
  for (let i = 0; i < 8; i += 1) set(size - 1 - i, 8, bit(i));
  for (let i = 8; i < 15; i += 1) set(8, size - 15 + i, bit(i));
  set(size - 8, 8, true);
}

function qrFormatBits(data) {
  let remainder = data << 10;
  for (let i = 14; i >= 10; i -= 1) {
    if (((remainder >>> i) & 1) !== 0) remainder ^= 0x537 << (i - 10);
  }
  return ((data << 10) | remainder) ^ 0x5412;
}

function pushCodewordBits(byte, output) {
  for (let i = 7; i >= 0; i -= 1) output.push(((byte >>> i) & 1) !== 0);
}

function qrReedSolomon(data, degree) {
  let generator = [1];
  for (let i = 0; i < degree; i += 1) generator = qrPolyMultiply(generator, [1, qrGfPow(2, i)]);
  const result = Array(degree).fill(0);
  data.forEach((byte) => {
    const factor = byte ^ result.shift();
    result.push(0);
    for (let i = 0; i < degree; i += 1) result[i] ^= qrGfMultiply(generator[i + 1], factor);
  });
  return result;
}

function qrPolyMultiply(left, right) {
  const result = Array(left.length + right.length - 1).fill(0);
  left.forEach((a, i) => {
    right.forEach((b, j) => {
      result[i + j] ^= qrGfMultiply(a, b);
    });
  });
  return result;
}

function qrGfPow(value, power) {
  let result = 1;
  for (let i = 0; i < power; i += 1) result = qrGfMultiply(result, value);
  return result;
}

function qrGfMultiply(a, b) {
  let result = 0;
  for (let i = 0; i < 8; i += 1) {
    if ((b & 1) !== 0) result ^= a;
    const carry = (a & 0x80) !== 0;
    a = (a << 1) & 0xff;
    if (carry) a ^= 0x1d;
    b >>>= 1;
  }
  return result;
}
async function shareCurrentGame(event) {
  event?.stopPropagation();
  if (!gameStarted()) return;
  const url = currentGameUrl();
  const title = "Пуля: " + state.convention;
  showShareQrPopover(url);
  if (navigator.share && window.matchMedia?.("(max-width: 720px)")?.matches) {
    try {
      await navigator.share({ title, text: title, url });
      return;
    } catch (error) {
      if (error?.name === "AbortError") return;
    }
  }
  await copyText(url);
  notify({ type: "success", id: "share-copied", message: "Ссылка скопирована в буфер" });
}

async function copyReport() {
  const totals = calculateTotals();
  const lines = [
    `Пуля преферанса: ${state.convention}`,
    `Размер пули: ${format(state.poolTarget)}`,
    `Закрытие: ${state.poolClosingMode === "total" ? "общая пуля" : "каждый игрок"}`,
    "",
    "Игрок\tПуля\tГора\tИтог",
    ...totals.map((total) => `${total.name}\t${format(total.pool)}\t${format(total.mountain)}\t${format(total.net)}`),
    "",
    "Журнал:",
    ...state.history.map(historyItemPlainText),
  ];
  await copyText(lines.join("\n"));
  notify({ type: "success", id: "report-copied", message: "Отчёт скопирован." });
}

function historyItemPlainText(item) {
  const marker = "\n[[history-details]]\n";
  const textValue = String(item || "");
  if (!textValue.includes(marker)) return textValue;
  const [summary, details] = textValue.split(marker);
  const container = document.createElement("div");
  container.innerHTML = details || "";
  const detailLines = [...container.querySelectorAll(".history-details > div")]
    .map((node) => normalizePlainText(node.textContent))
    .filter(Boolean);
  const fallback = detailLines.length ? "" : normalizePlainText(container.textContent);
  return [
    summary,
    ...(detailLines.length ? detailLines : fallback ? [fallback] : []).map((line) => `  ${line}`),
  ].join("\n");
}

function normalizePlainText(value) {
  return String(value || "").replace(/\s+/g, " ").trim();
}

async function copyText(value) {
  if (navigator.clipboard && window.isSecureContext) {
    try {
      await navigator.clipboard.writeText(value);
      return;
    } catch (error) {
      // Fall back for browser contexts that expose Clipboard API but deny write permission.
    }
  }
  const textarea = document.createElement("textarea");
  textarea.value = value;
  textarea.style.position = "fixed";
  textarea.style.opacity = "0";
  document.body.appendChild(textarea);
  textarea.select();
  document.execCommand("copy");
  textarea.remove();
}

// Persistence compatibility and state normalization
function normalizeState(source) {
  const players = Array.isArray(source.players) ? source.players : source.Players || state.players;
  const pool = Array.isArray(source.pool) ? source.pool : source.Pool || players.map(() => 0);
  const mountain = Array.isArray(source.mountain) ? source.mountain : source.Mountain || players.map(() => 0);
  const whists = Array.isArray(source.whists) ? source.whists : source.Whists || players.map(() => players.map(() => 0));
  const scoreCountingMode = source.scoreCountingMode === "manual" || source.ScoreCountingMode === "manual" ? "manual" : "live";
  const appearanceMode = source.appearanceMode === "dark" || source.AppearanceMode === "dark" ? "dark" : "light";
  const themeDefaults = defaultThemeColors(appearanceMode);
  const normalized = {
    gameTitle: String(source.gameTitle || source.GameTitle || "").trim(),
    convention: source.convention || source.Convention || "Сочи",
    poolTarget: Number(source.poolTarget || source.PoolTarget || 20),
    initialPoolTarget: Number(source.initialPoolTarget || source.InitialPoolTarget || source.poolTarget || source.PoolTarget || 20),
    raspassLevel: Number(source.raspassLevel || source.RaspassLevel || 0),
    themeColor: source.themeColor || source.ThemeColor || themeDefaults.themeColor,
    buttonTextColor: source.buttonTextColor || source.ButtonTextColor || themeDefaults.buttonTextColor,
    headerButtonColor: source.headerButtonColor || source.HeaderButtonColor || themeDefaults.headerButtonColor,
    headerButtonTextColor: source.headerButtonTextColor || source.HeaderButtonTextColor || themeDefaults.headerButtonTextColor,
    headerTextColor: source.headerTextColor || source.HeaderTextColor || themeDefaults.headerTextColor,
    headerColor: source.headerColor || source.HeaderColor || themeDefaults.headerColor,
    backgroundColor: source.backgroundColor || source.BackgroundColor || themeDefaults.backgroundColor,
    tableColor: source.tableColor || source.TableColor || themeDefaults.tableColor,
    clothColor: source.clothColor || source.ClothColor || themeDefaults.clothColor,
    fieldTextColor: source.fieldTextColor || source.FieldTextColor || themeDefaults.fieldTextColor,
    clothOpacity: normalizeClothOpacity(source.clothOpacity ?? source.ClothOpacity),
    textBackdropColor: source.textBackdropColor || source.TextBackdropColor || themeDefaults.textBackdropColor,
    textBackdropOpacity: normalizeTextBackdropOpacity(source.textBackdropOpacity ?? source.TextBackdropOpacity),
    textBackdropShadow: source.textBackdropShadow === true || source.TextBackdropShadow === true,
    lineColor: source.lineColor || source.LineColor || themeDefaults.lineColor,
    appearanceMode,
    scoreCountingMode,
    poolClosingMode: source.poolClosingMode === "total" || source.PoolClosingMode === "total" ? "total" : "each",
    scoresCalculated: typeof source.scoresCalculated === "boolean"
      ? source.scoresCalculated
      : typeof source.ScoresCalculated === "boolean"
        ? source.ScoresCalculated
        : scoreCountingMode === "live",
    players,
    pool,
    mountain,
    whists: players.map((_, i) => players.map((__, j) => Number((whists[i] || [])[j] || 0))),
    scoreLog: source.scoreLog || source.ScoreLog || null,
    lastScoreDelta: Array.isArray(source.lastScoreDelta)
      ? players.map((_, index) => Number(source.lastScoreDelta[index] || 0))
      : players.map(() => 0),
    lastChanged: normalizeLastChanged(source.lastChanged || source.LastChanged, players),
    history: Array.isArray(source.history) ? source.history : source.History || [],
    customConventions: Array.isArray(source.customConventions) ? source.customConventions.map(normalizeConventionConfig) : [],
    gameId: normalizeGameId(source.gameId || source.GameId),
    remoteUpdatedAt: Number(source.remoteUpdatedAt || source.RemoteUpdatedAt || 0) || null,
    lifecycleStatus: source.lifecycleStatus === "completed" || source.LifecycleStatus === "completed" ? "completed" : "active",
    completedAt: source.lifecycleStatus === "completed" || source.LifecycleStatus === "completed"
      ? Number(source.completedAt || source.CompletedAt || 0) || null
      : null,
    seatModelVersion: Number(source.seatModelVersion || 0),
    seats: Array.isArray(source.seats) ? source.seats : [],
    participants: Array.isArray(source.participants) ? source.participants : [],
    seatAssignments: Array.isArray(source.seatAssignments) ? source.seatAssignments : [],
    creatorParticipantId: source.creatorParticipantId || null,
    scoringRecordCount: Math.max(0, Number(source.scoringRecordCount || 0)),
    conventionStatsId: String(source.conventionStatsId || ""),
  };
  ensureSeatModel(normalized);
  if (!normalized.scoreLog) {
    const previous = { ...state };
    Object.assign(state, normalized);
    normalized.scoreLog = createScoreLog();
    Object.assign(state, previous);
  }
  return normalized;
}

function cloneState() {
  return JSON.parse(JSON.stringify(state));
}

function restoreState(snapshot) {
  Object.assign(state, normalizeState(snapshot));
  ensureScoreLog();
  renderConventionOptions();
  el.convention.value = state.convention;
  el.poolTarget.value = state.poolTarget;
  el.themeColor.value = state.themeColor;
  el.buttonTextColor.value = state.buttonTextColor;
  el.headerButtonColor.value = state.headerButtonColor;
  el.headerButtonTextColor.value = state.headerButtonTextColor;
  el.headerTextColor.value = state.headerTextColor;
  el.headerColor.value = state.headerColor;
  el.backgroundColor.value = state.backgroundColor;
  el.tableColor.value = state.tableColor;
  el.clothColor.value = state.clothColor;
  el.fieldTextColor.value = state.fieldTextColor;
  el.textBackdropColor.value = state.textBackdropColor;
  el.lineColor.value = state.lineColor;
  syncClothOpacityControl();
  syncTextBackdropEffectsControls();
  el.scoreCountingMode.value = state.scoreCountingMode;
  el.poolClosingMode.value = state.poolClosingMode;
  el.playerCount.value = state.players.length;
  hydrateSelectors();
  renderSetupPlayers();
  renderRoundRows();
  refresh();
  if (state.lifecycleStatus === "completed") void reconcileCompletedResult(state.history.some((item) => String(item).includes("досрочно")));
  const promptKey = state.gameId || "local";
  if (gameStarted() && activeAppView === "game" && state.lifecycleStatus !== "completed" && !participantSeat(state.seatAssignments, localParticipantId()) && seatChooserPromptedGameId !== promptKey) {
    queueMicrotask(() => openSeatChooser());
  }

}

function undoRecord() {
  if (isGameReadOnly()) return;
  if (undoStack.length === 0) return;
  redoStack.push(cloneState());
  restoreState(undoStack.pop());
  markScoresStale();
  refresh();
  saveAutosavedGame({ type: "undo", payload: {} });
}

function redoRecord() {
  if (isGameReadOnly()) return;
  if (redoStack.length === 0) return;
  undoStack.push(cloneState());
  restoreState(redoStack.pop());
  markScoresStale();
  refresh();
  saveAutosavedGame({ type: "redo", payload: {} });
}

function updateHistoryButtons() {
  el.undoButton.disabled = undoStack.length === 0;
  el.redoButton.disabled = redoStack.length === 0;
}

function getTricks() {
  return state.players.map((_, index) => clampNumber(document.querySelector(`[data-tricks="${index}"]`).value, 0, 10, 0));
}

function getRoles() {
  return state.players.map((_, index) => document.querySelector(`[data-role="${index}"]`).value);
}

function setTrickValue(index, value, touched) {
  const input = document.querySelector(`[data-tricks="${index}"]`);
  const picker = document.querySelector(`[data-picker="${index}"]`);
  if (!input || !picker) return;
  input.value = String(value);
  if (touched) input.dataset.touched = "true";
  picker.querySelectorAll("button").forEach((button) => {
    button.classList.toggle("active", Number(button.dataset.value) === value);
  });
  autoFillRemainingTricks(index);
  updateTrickValidation();
}

function activeTrickIndices() {
  if (el.gameType.value === "Ручной ввод") return [];
  if (el.gameType.value === "Мизер") return [Number(el.declarer.value || 0)];
  const roles = getRoles();
  if (isPassOnlyContract(roles)) return [Number(el.declarer.value || 0)];
  return state.players
    .map((_, index) => index)
    .filter((index) => roles[index] !== "Отдыхает");
}

function autoFillRemainingTricks(changedIndex) {
  if (el.gameType.value === "Ручной ввод") return;
  if (el.gameType.value === "Мизер") return;
  const active = activeTrickIndices();
  const untouched = active.filter((index) => {
    const input = document.querySelector(`[data-tricks="${index}"]`);
    return input && input.dataset.touched !== "true";
  });
  if (untouched.length !== 1) return;

  const target = untouched[0];
  if (target === changedIndex) return;
  const knownSum = sum(active.filter((index) => index !== target).map((index) => Number(document.querySelector(`[data-tricks="${index}"]`).value || 0)));
  const remaining = 10 - knownSum;
  if (remaining < 0 || remaining > 10) return;
  setTrickValueSilently(target, remaining);
}

function setTrickValueSilently(index, value) {
  const input = document.querySelector(`[data-tricks="${index}"]`);
  const picker = document.querySelector(`[data-picker="${index}"]`);
  if (!input || !picker) return;
  input.value = String(value);
  picker.querySelectorAll("button").forEach((button) => {
    button.classList.toggle("active", Number(button.dataset.value) === value);
  });
}

function updateTrickValidation() {
  if (!el.recordModal.classList.contains("open") || el.gameType.value === "Ручной ввод" || wizardStep !== trickWizardStep()) {
    showRecordValidation("");
    return;
  }
  try {
    validateTrickSum(false);
    showRecordValidation("");
  } catch (error) {
    showRecordValidation(error.message);
  }
}

function validateTrickSum(strict) {
  if (el.gameType.value === "Ручной ввод") return true;
  if (el.gameType.value === "Мизер") {
    const declarer = Number(el.declarer.value || 0);
    const input = document.querySelector(`[data-tricks="${declarer}"]`);
    if (input?.dataset.touched === "true") return true;
    throw new Error(`Нажмите «Сыграл» или укажите число взяток игрока ${state.players[declarer]}.`);
  }
  if (isPassOnlyContract()) return true;
  if (isHalfWhistContract()) return true;
  const active = activeTrickIndices();
  const total = sum(active.map((index) => Number(document.querySelector(`[data-tricks="${index}"]`).value || 0)));
  if (total === 10) return true;

  const missingPlayers = active
    .filter((index) => Number(document.querySelector(`[data-tricks="${index}"]`).value || 0) === 0)
    .map((index) => state.players[index]);
  const hint = missingPlayers.length ? ` Проверьте: ${missingPlayers.join(", ")}.` : "";
  if (total < 10) throw new Error(`Не хватает ${format(10 - total)} взяток до 10.${hint}`);
  throw new Error(`Лишние ${format(total - 10)} взяток: сумма должна быть равна 10.`);
}

function gameValue(contract) {
  return FIXED_GAME_VALUES[Number(contract)] || 0;
}

function gamePenalty(contract) {
  return gameValue(contract) * currentConvention().gamePenaltyMultiplier;
}

function whistPerTrick(contract) {
  return gameValue(contract) * currentConvention().whistTrickMultiplier;
}

function whistPenalty(contract) {
  const convention = currentConvention();
  const responsibility = convention.whistResponsibility || "half";
  const base = gamePenalty(contract);
  return responsibility === "full" ? base : base / 2;
}

function pushHistory(textValue) {
  const time = new Date().toLocaleTimeString("ru-RU", { hour: "2-digit", minute: "2-digit" });
  state.history.push(`${time} | ${textValue}`);
}

function appendLastHistoryDetails(before, after, scoreDeltas = []) {
  if (!state.history.length) return;
  const details = playerHistoryDetails(before, after, lastRecordOutcome, scoreDeltas);
  if (!details.length) return;
  state.history[state.history.length - 1] += `\n[[history-details]]\n<div class="history-details">${details.join("")}</div>`;
}

function playerHistoryDetails(before, after, outcome, scoreDeltas = []) {
  const details = [];
  after.players.forEach((player, index) => {
    const parts = [];
    const role = outcome?.roles?.[index];
    const tricks = outcome?.tricks?.[index];
    const skipPassOnlyTricks = outcomePassOnlyContract(outcome) && role === "Пас";
    const skipMisereDefender = outcome?.type === "misere" && index !== outcome.declarer;
    const poolDelta = Number(after.pool[index] || 0) - Number(before.pool[index] || 0);
    const mountainDelta = Number(after.mountain[index] || 0) - Number(before.mountain[index] || 0);
    const whistParts = [];

    if (role && !skipMisereDefender && !(after.players.length === 3 && role === "Отдыхает")) {
      parts.push(escapeHtml(roleLabel(role).toLowerCase()));
    }
    if (Array.isArray(outcome?.tricks) && !skipMisereDefender && role !== "Отдыхает" && !skipPassOnlyTricks) {
      parts.push(`взятки ${format(tricks)}`);
    } else if (Array.isArray(outcome?.tricks) && Number(tricks || 0) > 0) {
      parts.push(`взятки в прикупе ${format(tricks)}`);
    }
    if (poolDelta) parts.push(`Пуля ${signed(poolDelta)}`);
    if (mountainDelta) parts.push(`Гора ${signed(mountainDelta)}`);

    after.players.forEach((target, targetIndex) => {
      const whistDelta = Number(after.whists?.[index]?.[targetIndex] || 0) - Number(before.whists?.[index]?.[targetIndex] || 0);
      if (whistDelta) whistParts.push(`${signed(whistDelta)} на ${escapeHtml(target)}`);
    });
    if (whistParts.length) parts.push(`Висты ${whistParts.join(", ")}`);
    const scoreDelta = Number(scoreDeltas[index] || 0);
    if (scoreDelta) parts.push(`Итог ${signed(scoreDelta)}`);

    if (parts.length) {
      details.push(`<div><strong>${escapeHtml(player)}</strong>: ${parts.join("; ")}.</div>`);
    }
  });
  return details;
}

function outcomePassOnlyContract(outcome) {
  if (!outcome || outcome.type !== "contract" || !Array.isArray(outcome.roles)) return false;
  const declarer = Number(outcome.declarer ?? -1);
  const defenders = outcome.roles
    .map((role, index) => index === declarer || role === "Отдыхает" ? "" : role)
    .filter(Boolean);
  return defenders.length > 0 && defenders.every((role) => role === "Пас");
}

function buildLastChanged(before, after) {
  const pool = after.players.map((_, index) => Number(after.pool[index] || 0) !== Number(before.pool[index] || 0));
  const mountain = after.players.map((_, index) => Number(after.mountain[index] || 0) !== Number(before.mountain[index] || 0));
  const whists = after.players.map((_, i) => after.players.map((__, j) => (
    Number(after.whists?.[i]?.[j] || 0) !== Number(before.whists?.[i]?.[j] || 0)
  )));
  return { pool, mountain, whists };
}

function normalizeLastChanged(value, players) {
  if (!value) return null;
  return {
    pool: players.map((_, index) => Boolean(value.pool?.[index])),
    mountain: players.map((_, index) => Boolean(value.mountain?.[index])),
    whists: players.map((_, i) => players.map((__, j) => Boolean(value.whists?.[i]?.[j]))),
  };
}

function tricksText(tricks) {
  return state.players.map((player, index) => `${player}=${tricks[index]}`).join(", ");
}

function showMessage(message) {
  if (!message) {
    el.message?.replaceChildren();
    return null;
  }
  return notify({ type: "error", message });
}

const toastTimers = new Map();

function notify({ type = "info", message, duration = 10000, dismissible = true, id = "app-message" } = {}) {
  if (!el.message || !message) return null;
  const safeType = ["info", "success", "warning", "error"].includes(type) ? type : "info";
  const toastId = String(id || `${safeType}:${message}`);
  let toast = [...el.message.querySelectorAll(".app-toast")].find((item) => item.dataset.toastId === toastId);
  if (!toast) {
    toast = document.createElement("div");
    toast.className = "app-toast";
    toast.dataset.toastId = toastId;
    toast.setAttribute("role", safeType === "error" ? "alert" : "status");
    el.message.appendChild(toast);
  }
  toast.className = `app-toast app-toast-${safeType}`;
  toast.innerHTML = `<span class="app-toast-icon ui-icon" data-icon="${safeType}" aria-hidden="true"></span><span class="app-toast-message"></span>${dismissible ? '<button class="app-toast-close icon-button" type="button" aria-label="Закрыть уведомление"><span class="ui-icon" data-icon="close" aria-hidden="true"></span></button>' : ""}`;
  toast.querySelector(".app-toast-message").textContent = String(message);
  const dismiss = () => {
    window.clearTimeout(toastTimers.get(toastId));
    toastTimers.delete(toastId);
    toast.remove();
  };
  toast.querySelector(".app-toast-close")?.addEventListener("click", dismiss, { once: true });
  window.clearTimeout(toastTimers.get(toastId));
  if (duration > 0) toastTimers.set(toastId, window.setTimeout(dismiss, duration));
  return { id: toastId, dismiss };
}

function showRecordValidation(message) {
  if (el.recordValidationMessage) el.recordValidationMessage.textContent = message || "";
}

function launchCelebration() {
  launchSuitFirework(100, true);
}

function launchSuitFirework(count, mixed = false) {
  const emojis = mixed ? ["🥳", "🎈", "🎊", "🎉", "✨", "♠️", "♥️", "♦️", "♣️", "🎴"] : ["♠️", "♥️", "♦️", "♣️"];
  const rect = el.poolSheet.getBoundingClientRect();
  const originX = rect.left + rect.width / 2;
  const originY = rect.top + rect.height / 2;
  for (let i = 0; i < Math.max(1, Math.round(count)); i += 1) {
    const item = document.createElement("span");
    const angle = Math.random() * Math.PI * 2;
    const distance = 120 + Math.random() * 440;
    item.className = "confetti-emoji";
    item.textContent = emojis[Math.floor(Math.random() * emojis.length)];
    item.style.left = `${originX}px`;
    item.style.top = `${originY}px`;
    item.style.setProperty("--dx", `${Math.cos(angle) * distance}px`);
    item.style.setProperty("--dy", `${Math.sin(angle) * distance}px`);
    item.style.setProperty("--rot", `${Math.round(Math.random() * 720 - 360)}deg`);
    item.style.animationDelay = `${Math.random() * 120}ms`;
    document.body.appendChild(item);
    window.setTimeout(() => item.remove(), 1600);
  }
}

function average(values) {
  return values.length ? sum(values) / values.length : 0;
}

function sum(values) {
  return values.reduce((total, value) => total + Number(value || 0), 0);
}

function format(value) {
  return Number(value || 0).toLocaleString("ru-RU", { maximumFractionDigits: 1 });
}

function signed(value) {
  return value >= 0 ? `+${format(value)}` : format(value);
}

function formatSigned(value) {
  return value >= 0 ? `+${format(value)}` : format(value);
}

function clampNumber(value, min, max, fallback) {
  const number = Number(value);
  if (!Number.isFinite(number)) return fallback;
  return Math.min(max, Math.max(min, number));
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    "\"": "&quot;",
    "'": "&#39;",
  }[char]));
}

function node(tag, attrs) {
  const item = document.createElementNS("http://www.w3.org/2000/svg", tag);
  Object.entries(attrs).forEach(([key, value]) => item.setAttribute(key, value));
  return item;
}

function text(x, y, value, className, anchor = "start") {
  const item = node("text", { x, y, class: className, "text-anchor": anchor });
  item.textContent = value;
  return item;
}

function textCentered(x, y, value, className) {
  const item = node("text", {
    x,
    y,
    class: className,
    "text-anchor": "middle",
    "dominant-baseline": "central",
    "alignment-baseline": "central",
  });
  item.textContent = value;
  return item;
}

function applySheetTextBackdrops(svg) {
  svg.querySelectorAll(".sheet-text-backdrop").forEach((item) => item.remove());
  svg.querySelectorAll(".score-combo:not(.classic-score-combo)").forEach((scoreGroup) => {
    insertSheetBackdrop(scoreGroup, scoreGroup, { paddingX: 8, paddingY: 6, minWidth: 0, minHeight: 0, radius: 7 });
  });
  svg.querySelectorAll("text").forEach((textNode) => {
    if (textNode.closest(".score-combo")) return;
    if (textNode.closest(".classic-label-combo")) return;
    if (textNode.closest(".whist-vector-cell")) return;
    if (textNode.classList.contains("center-label") || textNode.classList.contains("center-value")) return;
    const className = textNode.getAttribute("class") || "";
    if (/whist-cell-value/.test(className)) return;
    const isWhistValue = /(?:whist-track|missing-whist|five-whist-value)/.test(className);
    const isPoolTrack = /pool-track/.test(className);
    const shortValue = textNode.textContent.trim().length <= 2 && isWhistValue;
    insertSheetBackdrop(textNode, textNode.parentNode, {
      paddingX: shortValue ? 8 : isPoolTrack ? 3 : 6,
      paddingY: shortValue ? 8 : isPoolTrack ? 3 : 5,
      minWidth: shortValue ? 46 : 0,
      minHeight: shortValue ? 58 : 0,
      radius: 6,
      copyTransform: true,
    });
  });
}

function insertSheetBackdrop(target, parent, options = {}) {
  let box;
  try {
    box = target.getBBox();
  } catch (error) {
    return;
  }
  if (!parent || !Number.isFinite(box.width) || !Number.isFinite(box.height) || box.width <= 0 || box.height <= 0) return;
  if (target.nodeName.toLowerCase() === "text") target.classList.add("sheet-backed-text");
  const paddingX = options.paddingX ?? 6;
  const paddingY = options.paddingY ?? 5;
  const width = Math.max(box.width + paddingX * 2, options.minWidth || 0);
  const height = Math.max(box.height + paddingY * 2, options.minHeight || 0);
  const rect = node("rect", {
    x: box.x + box.width / 2 - width / 2,
    y: box.y + box.height / 2 - height / 2,
    width,
    height,
    rx: options.radius ?? 6,
    ry: options.radius ?? 6,
    class: "sheet-text-backdrop",
  });
  const transform = options.copyTransform ? target.getAttribute("transform") : "";
  if (transform) rect.setAttribute("transform", transform);
  if (parent === target) parent.insertBefore(rect, parent.firstChild);
  else parent.insertBefore(rect, target);
}

function keepInside(pos, marginX, marginY) {
  return {
    x: Math.min(930 - marginX, Math.max(70 + marginX, pos.x)),
    y: Math.min(650 - marginY, Math.max(70 + marginY, pos.y)),
  };
}

void initialize().catch((error) => {
  logger.error("Application initialization failed", { reason: error?.message });
  showMessage("Не удалось полностью запустить приложение. Локальные данные не удалены.");
});
