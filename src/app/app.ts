/** Wires the scene, input and site pipeline together, and owns the frame loop. */
import * as THREE from 'three';
import { VRButton } from 'three/addons/webxr/VRButton.js';
import { config } from '../config';
import { planBuilding, type BuildingPlan, type RoomPlan } from '../layout/rooms';
import type { PosterPage } from '../layout/poster';
import { applyFaceKey, BOX, SUBMIT } from '../layout/searchKeys';
import { PODIUM, type HutPlacement } from '../layout/village';
import type { ClusterSpec } from '../layout/clusters';
import { buildRoom, clampDetail, type BuiltRoom, type DoorAction, type Interactable } from '../scene/interior';
import { context2d, createCanvas } from '../scene/canvas';
import { measureWith } from '../scene/painter';
import type { DoorStyle } from '../scene/door';
import { buildWorld, disposeWorld, type Hut, type World } from '../scene/world';
import { ENVIRONMENTS, isEnvironmentName, type EnvironmentName } from '../scene/environments/catalog';
import type { SocialState } from './social';
import { villageOf, type Cabin, type OtherVillage } from './villages';
import { saveEnvironmentChoice, startingEnvironment } from '../scene/environments/choice';
import { loadFetchedPage, loadSite, SiteCache, SiteLoadError } from '../site/loader';
import { siteJarToken, withSiteJar, SITE_JAR_HEADER } from './siteJar';
import { logoForCache } from '../site/logoCheck';
import { isErrorTitle } from '../site/errorTitle';
import { applyIgnoreRules, IgnoreRules } from '../site/ignoreRules';
import { BlockedSites, REFUSED_STATUS } from '../site/blockedSites';
import type { SiteModel } from '../site/model';
import { pageInfoFor, pageTitleFor } from '../site/pageInfo';
import type { DoorLook, PageInfo, PageInfoCache } from '../site/pageInfoCache';
import { loadSearch, searchCabinLook, searchQueryOf, searchUrl } from '../site/search';
import { signOut, type Account } from './account';
import { BookmarkPanel } from './bookmarkPanel';
import { PlacesPanel } from './placesPanel';
import { SettingsPanel } from './settingsPanel';
import { DEFAULT_TREE_DENSITY, isTreeDensity, type TreeDensity } from '../layout/treeDensity';
import { saveTreeDensity, startingTreeDensity } from './treeChoice';
import { isVillageLayout, LAYOUT_LABELS, saveLayoutChoice, startingLayout } from './layoutChoice';
import { VILLAGE_LAYOUTS, type VillageLayout } from '../layout/clusters';
import { Splash, splashWanted } from './splash';
import type { Bookmark } from './bookmarks';
import { browserStorage, normalizeSiteInput, type BookmarkStore, type KeyValueStore } from './bookmarkStore';
import { avatarCamera, aimAvatarCamera, type AvatarCameraOutput } from './avatarCamera';
import { AvatarRuntime, applyAvatarSelection, startupAvatarFailure } from './avatarRuntime';
import { startingAvatar } from './avatarChoice';
import { constrainPlayerPosition, roomCollisionSpace, worldCollisionSpace, type CollisionSpace } from './avatarCollision';
import { EYE_HEIGHT, PITCH_LIMIT } from '../scene/avatars/avatarView';
import { HEADSET_AVATAR_NOTICE } from '../scene/avatars/catalog';
import { cardinal, headingFromDirection, Hud, HUD_BUTTONS, sliderPosition, speedAt, viewExtents, type HudControlId, DEVELOPMENT_HUD_BUTTONS, isDevelopmentHudButton } from './hud';
import { HudOverlay, domOverlayUsable, vrSessionInit, type DevelopmentPanelKind } from './hudOverlay';
import { hudKeyboardModel, isFormTextControl } from './hudKeyboard';
import { originalPageView, decisionView } from './development';
import { KeyState } from './keyState';
import { readMotion } from './motion';
import { loadSession, SessionWriter, type Session } from './session';
import { captureTrailUse, resolveTrailUse, type TrailUseContext } from './trailUses';
import type { TrailCommitResult } from './navigator';
import { Navigator, type Location, type Pose } from './navigator';
import { ButtonEdge, SnapTurn, stickToMovement, thumbstick } from './xrInput';
import { FormController, type FormOutcome, type SiteRequest, type SiteResponse } from './formController';
import { formKeyboardKeys } from '../layout/formKeyboard';
import { classifyFormNavigationOutcome, formNavigationFailureMessage } from './formOutcome';
import type { FormBlock, FormControl } from '../site/model';
import type { FetchedPage } from '../site/loader';
import { FormExecutorClient } from './formExecutorClient';

function inputModeFor(type: string): string {
  if (type === 'number' || type === 'range') return 'decimal';
  if (type === 'email') return 'email';
  if (type === 'url') return 'url';
  if (type === 'tel') return 'tel';
  return 'text';
}

const OPEN_KEYS = new Set(['Space', 'KeyE', 'Enter']);
const MOVEMENT_KEYS = new Set(['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', 'KeyW', 'KeyA', 'KeyS', 'KeyD']);
/** A press that moves less than this is a click rather than a drag. */
const DRAG_THRESHOLD_PX = 5;
/** The HUD is close, and a longer reach than this would only risk hitting something behind it. */
const HUD_REACH = 9;
const POINTER_LINE_LENGTH = 40;
const FADE_MS = 220;
const DOOR_OPEN_MS = 420;
const CONCURRENT_PREVIEWS = 3;
const DEFAULT_DOOR_FONT = 'Georgia, serif';
const DEFAULT_DOOR_COLOUR = '#6b4a2e';
/** Just off-centre: paths meet exactly at the origin, and a vertex on the camera plane clips badly. */
/** Where someone's choice to hide the keyboard help is kept. */
const HELP_KEY = 'vr-browser.help';
const SPAWN: Pose = { x: 0.2, z: 2.1, yaw: 0 };
/** Where you stand to use the podium. */
const AT_PODIUM: Pose = { x: 0, z: PODIUM.z + 1.5, yaw: 0 };
/** How far in front of a door you end up when moved to it. */
const MOVE_TO_DISTANCE = 3.2;
/** However fast and however low the frame rate, a step this size can't pass through a wall. */
const MAX_MOVE_STEP = 0.3;
const CABIN_RISE_MS = 700;
const CABIN_RISE_FROM = -5.5;
const CONCURRENT_DOOR_LOOKUPS = 3;
const SPEED_KEY = 'vr-browser.speed';
const HUD_OPACITY_KEY = 'hyperspace.hud.opacity';
const ARRIVAL_X = 0.2;
/**
 * Visual screenshot tuning on top of the contract's initial -0.02 rad pitch bias: at the close 3 m boom, -0.02 frames the head/torso but cuts the feet on a 1600×900 view.
 * -0.12 rad (~-6.9°) centres the upper body and brings the whole 1.75–2.02 m figure, including feet and held props, into frame, without moving boom, avatar yaw, pitch limits or collision.
 * This is an App integration constant, not a change to avatarView's documented default; aim helpers use the same value.
 */
const APP_AVATAR_CAMERA_CONSTANTS = { pitchBias: -0.12 } as const;
const BRAND_GAP_PX = 6;
const SESSION_SAVE_MS = 1000;

interface Tween {
  start: number;
  duration: number;
  step: (t: number) => void;
  done: () => void;
}

interface RayHit {
  interactable: Interactable;
  resolved: { label: string; action: DoorAction };
}

export class App {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera: THREE.PerspectiveCamera;
  private readonly rig = new THREE.Group();
  private readonly hud: Hud;
  private world: World;
  private bookmarks: Bookmark[];
  /** The other villages: a feed's latest items, a friend's shared links. */
  private others: OtherVillage[] = [];
  /** Feeds or friends were changed in the panel: the other villages are fetched again when it closes. */
  private villagesChanged = false;
  /** Every cabin in the landscape, in the order the world builds them: yours, then each other village's. */
  private cabins: Cabin[] = [];
  private readonly skySeed = Math.floor(Math.random() * 2 ** 32);
  /** What the village stands in: someone's own choice, or else the settings'. */
  private environmentName: EnvironmentName;
  private layoutName: VillageLayout;
  /** How thickly the trees grow, from 0 (none) to 4 (dense). */
  private treeDensityValue: TreeDensity = DEFAULT_TREE_DENSITY;
  private readonly panel: BookmarkPanel;
  private readonly placesPanel: PlacesPanel;
  /** The landscape, friends and feeds, from the cog. Only with somewhere to keep them. */
  private readonly settingsPanel: SettingsPanel | null;
  private readonly splash: Splash;
  private readonly searchInput: HTMLInputElement;
  private readonly formInput: HTMLInputElement;
  private readonly formTextarea: HTMLTextAreaElement;
  /** Which podium text control, if any, is being edited, and whether it is a textarea. */
  private formEntry?: { formId: string; controlId: string; area: boolean };
  /** Per-entered-building form state/behaviour/submission. */
  private forms: FormController | null = null;
  /** One-time confirmations for forms that send somewhere else, by destination. */
  private readonly formConfirmations = new Map<string, number>();
  private readonly ignoreRules: IgnoreRules;
  /** Sites that turn us away, which get no cabin. A cache, so always this browser's. */
  private readonly refused = new BlockedSites(browserStorage());
  private ignoreChanged = false;
  private searchStatus: string | undefined;
  private searching = false;
  /** The latest search, whose results stand in the search cabin. */
  private searchCabinState: { url: string; query: string; detail?: string; style: DoorStyle } | null = null;
  private readonly sessionWriter: SessionWriter;
  private lastSessionSave = 0;
  /** Nothing is saved until the last visit has been put back, or it would be overwritten. */
  private resumed = false;
  /** Bookmark edits wait for the panel to close, and are then applied together. */
  private bookmarksChanged = false;
  private afterPanelClose: (() => void | Promise<void>) | null = null;
  private readonly nav = new Navigator();
  /**
   * Last successful trail-arrival commit, for ?debug assertions and Development-adjacent diagnostics only.
   * Form stamps are structural hashes already produced by historyTrail; field values and hidden tokens never enter it.
   * Back/Home/restore clear it because those are trail edits, not arrivals.
   */
  private lastTrailCommit: { action: 'push' | 'reset' | 'replace'; index: number; depth: number; url: string; form?: { sourceKey: string; signature: string; occurrence?: string } } | null = null;
  /** Test/debug seam: make the next actual building construction fail after a successful trail commit, to prove failure behaviour. */
  private failNextBuildingForTest = false;
  /**
   * Building entries and form navigations use a per-browser cookie jar. Cabin previews/search don't:
   * a preview must never put an item in a basket or make its title personal just by being looked at.
   */
  private readonly sites = new SiteCache((url) => (searchQueryOf(url) === null ? loadSite(url, this.jarFetch) : loadSearch(url, this.publicFetch)));
  private readonly previewSites = new SiteCache((url) => (searchQueryOf(url) === null ? loadSite(url, this.publicFetch) : loadSearch(url, this.publicFetch)));
  private jarTokenValue = '';
  private readonly publicFetch: typeof fetch = (input, init) => fetch(input, init);
  private readonly jarFetch: typeof fetch = (input, init) => fetch(input, withSiteJar(init, this.jarTokenValue));
  private readonly raycaster = new THREE.Raycaster();
  private readonly measure = measureWith(context2d(createCanvas(4, 4)));

  private yaw = 0;
  private pitch = 0;
  private busy = false;
  private tweens: Tween[] = [];
  private lastTime = 0;
  private readonly keys = new KeyState();
  /** Multiplies the walking speed, set with the slider on the HUD. */
  private speed = config().movement.defaultSpeed;
  private draggingSlider = false;
  private draggingTransparencySlider = false;
  private readonly controllerOnSlider = new Set<THREE.Group>();
  private readonly controllerOnTransparencySlider = new Set<THREE.Group>();
  /** Whether they come by themselves. Tests that compare pictures of the sky turn this off. */
  private shootingStars = true;
  /** Whether the stars and moon move. Tests that compare pictures keep them still. */
  private skyTurns = true;
  private dragging = false;
  private dragDistance = 0;
  /** Where the mouse is, in device coordinates; null when aiming by the ring instead. */
  private pointer: THREE.Vector2 | null = null;
  /** Debug captures can hide the aiming ring without using a pointer, for clean screenshots. */
  private reticleHidden = false;
  /** Test/debug seam: drive text activation down the headset branch while keeping desktop aim/rendering. */
  private headsetTextEntryOverride = false;
  /** HUD buttons being held down, by whatever is holding them. */
  private readonly heldButtons = new Set<HudControlId>();
  private readonly mouseHeld = new Set<HudControlId>();
  private readonly controllerHeld = new Map<THREE.Group, HudControlId>();
  private readonly controllerOnHud = new Set<THREE.Group>();
  private previewsDone = 0;
  private hutTitles: string[];

  private building: { url: string; model: SiteModel; formsModel: SiteModel; plan: BuildingPlan; controller: FormController | null } | null = null;
  private room: BuiltRoom | null = null;
  private roomPlan: RoomPlan | null = null;
  private interactables: Interactable[] = [];
  private occluders: THREE.Object3D[] = [];
  private hovered: RayHit | null = null;

  private readonly hudOverlay: HudOverlay;
  private hudTransparencyValue = 100;
  private developmentEnabledValue = false;
  private avatarViewOffset = { right: 0, up: 1.9, back: 1.2 };
  private avatarScaleValue = 0.75;
  /** DOM overlay reported by the current immersive session, if it supports one. */
  private domOverlayState: string | null = null;
  private readonly xrControllers: THREE.Group[] = [];
  private readonly xrSources = new Map<THREE.Group, XRInputSource>();
  private readonly snapTurn = new SnapTurn();
  private readonly xrBack = new ButtonEdge();
  /** Live avatar owner. Created once in the constructor from storage; attached to the rig, never to the camera. */
  private readonly avatarRuntime: AvatarRuntime;
  /** Room/world collision inputs shared by movement and the third-person boom; built once per room/world, reused each frame. */
  private avatarCollisionSpace: CollisionSpace | null = null;
  /** Most recent derived view/boom, for debug output and tests; camera itself is the live source of truth. */
  private lastAvatarCamera: AvatarCameraOutput | null = null;
  /** Debug-only simulated presentation flag; production uses renderer.xr.isPresenting exactly. */
  private avatarXrDebug = false;

  constructor(
    container: HTMLElement,
    private readonly store: BookmarkStore,
    private readonly pageInfo: PageInfoCache,
    private readonly account: Account = { authRequired: false, user: null },
    /** Feeds, friends and settings kept with the account (or, for feeds, in this browser). */
    private readonly social: SocialState | null = null,
    /** Where your own things are kept (where you were, speed, ignored links, the welcome): the account's when signed in. */
    private readonly storage: KeyValueStore | null = browserStorage(),
  ) {
    this.jarTokenValue = siteJarToken(storage);
    this.environmentName = startingEnvironment(storage, config().world.environment);
    this.layoutName = startingLayout(storage, config().world.layout);
    this.treeDensityValue = startingTreeDensity(social?.signedIn ? social.settings.treeDensity : undefined, storage);
    try {
      const savedOpacity = storage?.getItem(HUD_OPACITY_KEY);
      if (savedOpacity !== null && savedOpacity !== undefined) this.hudTransparencyValue = Math.max(25, Math.min(100, Number(savedOpacity) || 100));
      else {
        // Migrate the former 0–85% transparency preference to the new 25–100% opacity scale.
        const oldTransparency = Number(storage?.getItem('hyperspace.hud.transparency') ?? 0) || 0;
        this.hudTransparencyValue = Math.max(25, Math.min(100, 100 - oldTransparency));
      }
      const savedDevelopment = storage?.getItem('hyperspace.development.enabled');
      const savedAvatarOffset = storage?.getItem('hyperspace.avatar.view-offset');
      const savedAvatarScale = Number(storage?.getItem('hyperspace.avatar.scale') ?? 0.75);
      if (Number.isFinite(savedAvatarScale)) this.avatarScaleValue = Math.max(0.3, Math.min(1.6, savedAvatarScale));
      if (savedAvatarOffset) {
        const parsed = JSON.parse(savedAvatarOffset) as Partial<typeof this.avatarViewOffset>;
        for (const axis of ['right', 'up', 'back'] as const) if (typeof parsed[axis] === 'number' && Number.isFinite(parsed[axis])) this.avatarViewOffset[axis] = parsed[axis]!;
      }
      this.developmentEnabledValue = savedDevelopment === null || savedDevelopment === undefined ? true : savedDevelopment === 'true';
    } catch { this.hudTransparencyValue = 100; this.developmentEnabledValue = true; }
    this.ignoreRules = new IgnoreRules(storage);
    this.sessionWriter = new SessionWriter(storage);
    this.bookmarks = [...store.list];
    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(window.innerWidth, window.innerHeight);
    this.renderer.xr.enabled = true;
    this.renderer.xr.setReferenceSpaceType('local-floor');
    this.renderer.xr.setFoveation(0.5);
    container.appendChild(this.renderer.domElement);

    this.cabins = this.allCabins();
    this.hutTitles = this.cabins.map((b) => b.title);
    this.world = this.createWorld();
    this.scene.add(this.world.group);
    this.scene.background = new THREE.Color(0x03040c);

    this.avatarCollisionSpace = worldCollisionSpace(this.world.colliders, this.world.dims.walkRadius);
    const farPlane = this.world.dims.mountainOuter * 2;
    this.camera = new THREE.PerspectiveCamera(70, window.innerWidth / window.innerHeight, 0.05, farPlane);
    this.camera.position.y = EYE_HEIGHT;
    this.rig.add(this.camera);
    this.scene.add(this.rig);
    // Build before the first Settings/frame can ask for it. Storage is already synchronous in memory (including AccountStorage), so invalid saved state simply starts first person. A build failure is carried to Settings/HUD, and never throws into the app.
    this.avatarRuntime = new AvatarRuntime(startingAvatar(storage), undefined, this.rig);
    this.applyAvatarScale();
    this.hud = new Hud(this.camera);
    this.hud.setViewport(this.camera.aspect, this.camera.fov, window.innerHeight);
    this.hud.setSpeed(this.speed);
    this.hud.setTransparency(this.hudTransparencyValue);
    this.hud.setDevelopmentEnabled(false);
    this.restoreSpeed();
    this.applyPageSettings();
    this.placeBrand();

    this.setWorldInteractables();
    this.setPose(SPAWN);
    this.panel = new BookmarkPanel(container, {
      list: () => this.store.list,
      add: (address, name) => this.addSite(address, name),
      update: (url, address, name) => this.updateSite(url, address, name),
      remove: (url) => this.editBookmarks(() => this.store.remove(url)),
      reorder: (url, delta) => this.editBookmarks(() => this.store.move(url, delta)),
      moveTo: (url) => this.closePanelThen(() => this.moveToCabin(url)),
      ignoreRules: () => this.ignoreRules.list,
      addIgnoreRule: (fragment, site) => {
        const problem = this.ignoreRules.add(fragment, site);
        if (!problem) this.ignoreChanged = true;
        return problem;
      },
      removeIgnoreRule: (rule) => {
        this.ignoreRules.remove(rule);
        this.ignoreChanged = true;
      },
      reset: () => this.editBookmarks(() => this.store.reset()),
      refused: (url) => this.refused.has(url),
      clearCache: () => {
        this.pageInfo.clear();
        // Every site gets another chance, sites that turned us away included.
        this.refused.clear();
        this.sites.clear();
        this.previewSites.clear();
        this.bookmarksChanged = true;
        this.hud.flash('Titles and logos will be fetched afresh', 4000);
      },
      closed: () => void this.panelClosed(),
      // No rebuild: the cabin is the same, only who else can see it changes.
      setShared: (url, shared) => {
        this.store.setShared(url, shared);
        this.settingsPanel?.refresh();
      },
      shareMode: () => (this.social?.signedIn ? this.social.settings.shareMode : null),
    });
    const socialState = this.social;
    this.settingsPanel = socialState
      ? new SettingsPanel(container, {
          state: socialState,
          environments: ENVIRONMENTS.map(({ name, label }) => ({ name, label, thumbnail: `/environments/${name}.jpg` })),
          layouts: VILLAGE_LAYOUTS.map((name) => ({ name, label: LAYOUT_LABELS[name] })),
          currentLayout: () => this.layoutName,
          currentTreeDensity: () => this.treeDensityValue,
          ...(config().hud.help
            ? {
                showHelp: () => this.helpWanted(),
                onShowHelp: (shown: boolean) => this.setHelpWanted(shown),
              }
            : {}),
          // The settings save it, to the account or this browser; this grows the trees.
          onTreeDensity: (level: number) => {
            if (isTreeDensity(level)) void this.setTreeDensity(level);
          },
          onLayout: (name: string) => {
            if (isVillageLayout(name)) void this.setLayout(name);
          },
          currentAvatarViewOffset: () => ({ ...this.avatarViewOffset }),
          currentAvatarScale: () => this.avatarScaleValue,
          onAvatarScale: (value: number) => {
            if (!Number.isFinite(value)) return;
            this.avatarScaleValue = Math.max(0.3, Math.min(1.6, value));
            this.applyAvatarScale();
            this.syncAvatarView();
            try { this.storage?.setItem('hyperspace.avatar.scale', String(this.avatarScaleValue)); } catch { /* The live adjustment still applies for this visit. */ }
          },
          onAvatarViewOffset: (axis: 'right' | 'up' | 'back', value: number) => {
            const limits = { right: [-1.5, 1.5], up: [1.2, 3], back: [0.5, 5] } as const;
            const [min, max] = limits[axis];
            if (!Number.isFinite(value)) return;
            this.avatarViewOffset[axis] = Math.max(min, Math.min(max, value));
            this.syncAvatarView();
            try { this.storage?.setItem('hyperspace.avatar.view-offset', JSON.stringify(this.avatarViewOffset)); } catch { /* The live adjustment still applies for this visit. */ }
          },
          currentDevelopmentEnabled: () => this.developmentEnabledValue,
          onDevelopmentEnabled: (enabled: boolean) => {
            this.developmentEnabledValue = !!enabled;
            this.hud.setDevelopmentEnabled(this.developmentEnabledValue && this.building !== null);
            this.hudOverlay.setDevelopmentEnabled(this.developmentEnabledValue);
            try { this.storage?.setItem('hyperspace.development.enabled', String(this.developmentEnabledValue)); } catch { /* The switch remains active for this visit. */ }
          },
          currentEnvironment: () => this.environmentName,
          onEnvironment: (name: string) => {
            if (isEnvironmentName(name)) void this.setEnvironment(name);
          },
          // Settings radios call this synchronously: runtime swaps the rig child, then this writes storage. Effective state is returned for the panel.
          currentAvatar: () => this.avatarRuntime?.selection ?? null,
          avatarStartupError: () => startupAvatarFailure(this.avatarRuntime),
          onAvatar: (choice) => this.changeAvatar(choice),
          onFeedsChanged: () => {
            this.villagesChanged = true;
          },
          onFriendsChanged: () => {
            this.villagesChanged = true;
          },
          onShareChanged: () => this.panel.refresh(),
          bookmarks: () => this.store.list,
          ...(this.account.user
            ? {
                account: this.account.user,
                signOut: () => {
                  void signOut()
                    .catch((err) => console.warn('Signing out failed:', err))
                    .finally(() => location.reload());
                },
              }
            : {}),
          closed: () => void this.panelClosed(),
        })
      : null;
    this.placesPanel = new PlacesPanel(container, {
      places: () => this.world.land.clusters.map((c) => ({ key: c.key, kind: c.kind, title: c.title, cabins: c.village.huts.length })),
      go: (key) => {
        this.renderer.domElement.focus();
        void this.jumpTo(key);
      },
      closed: () => this.renderer.domElement.focus(),
    });
    this.searchInput = this.createSearchInput(container);
    const entries = this.createFormEntries(container);
    this.formInput = entries.input;
    this.formTextarea = entries.textarea;
    window.addEventListener('pagehide', () => {
      this.pageInfo.flush();
      this.saveSession();
    });
    this.hudOverlay = new HudOverlay(container, {
      development: this.developmentEnabledValue,
      onKeyboardKey: (key) => { void this.pressHudKeyboardKey(key); },
    });
    this.hudOverlay.setHudOpacity(this.hudTransparencyValue);
    const keyboardHelp = document.getElementById('help');
    if (keyboardHelp) keyboardHelp.style.opacity = String(this.hudTransparencyValue / 100);
    this.splash = new Splash(container, this.storage, () => this.renderer.domElement.focus());
    if (splashWanted(this.storage)) this.splash.open();
    this.bindDesktopInput();
    this.bindXr();
    const startupAvatarProblem = startupAvatarFailure(this.avatarRuntime);
    if (startupAvatarProblem) this.hud.flash(startupAvatarProblem, 8000); // Settings also carries it in the fieldset when opened.
    void this.loadPreviews(this.world);
  }

  /** Shows a message on the HUD for a while. */
  flash(message: string): void {
    this.hud.flash(message, 6000);
  }

  /** The browser's Back: closes whatever is open over the view, or else goes back a page. */
  browserBack(): void {
    if (this.splash.isOpen) this.splash.close();
    else if (this.openOverlay) this.openOverlay.close();
    else void this.goBack();
  }

  start(): void {
    this.renderer.setAnimationLoop((time) => this.frame(time));
    void this.resume();
    if (this.social) {
      void this.refreshVillages();
      // Feeds move on, and a friend sharing everything adds cabins without telling anyone.
      setInterval(() => void this.refreshVillages(), VILLAGE_REFRESH_MS);
    }
  }

  // --- Picking up where you left off ----------------------------------------------------

  private session(): Session {
    const cabin = this.searchCabinState;
    return {
      history: this.nav.history,
      pose: this.pose(),
      pitch: this.pitch,
      searchText: this.searchInput.value,
      ...(cabin ? { searchCabin: { query: cabin.query, ...(cabin.detail ? { detail: cabin.detail } : {}) } } : {}),
    };
  }

  private saveSession(): void {
    if (this.resumed) this.sessionWriter.save(this.session());
  }

  /** Puts everything back as it was before the page was reloaded. */
  private async resume(): Promise<void> {
    const saved = loadSession(this.storage);
    try {
      if (!saved) return;
      this.searchInput.value = saved.searchText;
      if (saved.searchCabin) this.placeSearchCabin(saved.searchCabin.query, saved.searchCabin.detail, false);
      this.showPodium();
      this.nav.restoreHistory(saved.history);
      await this.exclusive(() =>
        this.faded(async () => {
          await this.restore({ location: this.nav.current, pose: saved.pose });
          this.pitch = Math.max(-PITCH_LIMIT, Math.min(PITCH_LIMIT, saved.pitch));
          this.applyOrientation();
          // The village may have changed, and something may now stand here.
          this.moveBy(0, 0);
        }),
      );
    } finally {
      this.resumed = true;
    }
  }

  // --- Bookmarks ------------------------------------------------------------------------

  /** Yours first, so that your cabins keep their places whatever else comes and goes. */
  private allCabins(): Cabin[] {
    return [...this.bookmarks, ...this.others.flatMap((village) => village.cabins)];
  }

  private clusterSpecs(): ClusterSpec[] {
    return [
      { key: 'home', kind: 'home', title: 'Your cabins', count: this.bookmarks.length },
      ...this.others.map((village) => ({ key: village.key, kind: village.kind, title: village.title, count: village.cabins.length })),
    ];
  }

  private createWorld(): World {
    const styles = this.cabins.map((b) => ({ title: b.title, background: DEFAULT_DOOR_COLOUR, font: DEFAULT_DOOR_FONT }));
    // A rebuilt world carries on with the sky where the old one had got to. (On the first build there's none.)
    const world = buildWorld(styles, this.skySeed, { skyTime: (this.world as World | undefined)?.skyTime, environment: this.environmentName, clusters: this.clusterSpecs(), layout: this.layoutName, treeDensity: this.treeDensityValue });
    // Before anything is drawn, so that a cabin known to be refused never appears at all.
    this.hideRefused(world);
    return world;
  }

  /** Dresses a cabin as its site looks. */
  private dressCabin(hut: Hut, index: number, bookmark: Bookmark, info: PageInfo & { look: DoorLook }): void {
    const title = bookmark.custom ? bookmark.title : (info.title ?? bookmark.title);
    this.hutTitles[index] = title;
    hut.door.paint({
      title,
      detail: clampDetail(info.description),
      background: info.look.background,
      color: info.look.color,
      font: info.look.font,
      fontWeight: info.look.fontWeight,
      logoSrc: info.logoSrc,
      logoBackground: info.logoBackground,
    });
    hut.setPalette(info.look.accent, info.look.pageBackground);
  }

  /** Reads a site's outward appearance from its model. */
  private async describeSite(model: SiteModel): Promise<PageInfo & { look: DoorLook }> {
    const logoSrc = model.logo ? ((await logoForCache(model.logo.src)) ?? model.logo.src) : undefined;
    const detail = model.description ?? (model.logo?.alt !== model.title ? model.logo?.alt : undefined);
    return {
      title: model.title,
      ...(detail ? { description: detail } : {}),
      ...(logoSrc ? { logoSrc, logoBackground: model.logo?.background ?? model.palette.background } : {}),
      look: {
        background: model.style.nav.background,
        color: model.style.nav.color,
        font: model.style.nav.fontFamily,
        fontWeight: model.style.nav.fontWeight,
        accent: model.palette.accent,
        pageBackground: model.palette.background,
      },
    };
  }

  /**
   * Dresses each cabin as its site: from the cache where possible, which takes no requests at
   * all, and otherwise by loading the site in the background.
   */
  private async loadPreviews(world: World): Promise<void> {
    const bookmarks = this.cabins;
    const pending: number[] = [];
    /** Cabins dressed as another site, by that site. */
    const wearing = new Map<string, number[]>();
    for (const village of this.others) if (village.logo) world.setVillageLogo(village.key, village.logo);
    bookmarks.forEach((bookmark, index) => {
      // A feed's item is named by the feed, and its door shows the feed's site rather than each article fetched in turn.
      if (bookmark.preview === false) {
        if (bookmark.site) (wearing.get(bookmark.site) ?? wearing.set(bookmark.site, []).get(bookmark.site)!).push(index);
        this.previewsDone++;
        return;
      }
      // Known to turn us away: no cabin, and nothing to fetch until it's tried again tomorrow.
      if (this.refused.has(bookmark.url)) {
        this.previewsDone++;
        return;
      }
      const cached = this.pageInfo.get(bookmark.url);
      // Older versions could remember an error page as if it were the site.
      if (cached?.look && !isErrorTitle(cached.title)) {
        this.dressCabin(world.huts[index], index, bookmark, { ...cached, look: cached.look });
        this.previewsDone++;
      } else {
        pending.push(index);
      }
    });
    const worker = async () => {
      for (let index = pending.shift(); index !== undefined; index = pending.shift()) {
        try {
          const model = await this.previewSites.get(bookmarks[index].url);
          if (model.problemStatus === REFUSED_STATUS) {
            this.refuse(world, index, bookmarks[index].url);
            continue;
          }
          // An error page says nothing about the site. It keeps its name, and isn't remembered.
          if (model.problem) {
            if (world === this.world) world.huts[index].door.paint({ title: bookmarks[index].title, detail: `Not available just now: ${model.problem}`, background: DEFAULT_DOOR_COLOUR, font: DEFAULT_DOOR_FONT });
            continue;
          }
          const info = await this.describeSite(model);
          this.pageInfo.set(bookmarks[index].url, info);
          // The world may have been rebuilt with different cabins by now.
          if (world !== this.world) return;
          this.dressCabin(world.huts[index], index, bookmarks[index], info);
        } catch (err) {
          if (err instanceof SiteLoadError && err.status === REFUSED_STATUS) {
            this.refuse(world, index, bookmarks[index].url);
            continue;
          }
          // The cabin keeps its bookmark name, and opening it will report the problem.
          console.warn(`Preview failed for ${bookmarks[index].url}:`, err);
        } finally {
          if (world === this.world) this.previewsDone++;
        }
      }
    };
    await Promise.all([...Array.from({ length: CONCURRENT_PREVIEWS }, worker), this.dressAsSites(world, wearing)]);
  }

  /** Dresses each feed's cabins as the feed's site: its logo and colours, each keeping its own title, with the site named beneath. */
  private async dressAsSites(world: World, wearing: Map<string, number[]>): Promise<void> {
    for (const [site, indices] of wearing) {
      let info: (PageInfo & { look: DoorLook }) | null = null;
      const cached = this.pageInfo.get(site);
      if (cached?.look && !isErrorTitle(cached.title)) info = { ...cached, look: cached.look };
      else {
        try {
          const model = await this.previewSites.get(site);
          if (model.problem) continue;
          info = await this.describeSite(model);
          this.pageInfo.set(site, info);
        } catch (err) {
          console.warn(`Could not dress cabins as ${site}:`, err);
          continue;
        }
      }
      if (world !== this.world) return;
      // The feed's village floats its site's logo beside its name.
      if (info.logoSrc) for (const village of this.others) if (village.cabins.some((cabin) => cabin.site === site)) world.setVillageLogo(village.key, info.logoSrc, info.logoBackground);
      for (const index of indices) {
        const cabin = this.cabins[index];
        this.dressCabin(world.huts[index], index, { url: cabin.url, title: cabin.title, custom: true }, { ...info, ...(info.title ? { description: info.title } : {}) });
      }
    }
  }

  /** Relabels a room's doors from what the pages behind them say about themselves. */
  private async dressLinkDoors(room: BuiltRoom, currentTitle: string): Promise<void> {
    const queue = [...room.linkDoors];
    const worker = async () => {
      for (let door = queue.shift(); door; door = queue.shift()) {
        const target = door;
        const info = await pageInfoFor(target.href, this.pageInfo);
        if (this.room !== room) return;
        if (info) {
          target.dress({
            title: pageTitleFor(info.title, currentTitle),
            detail: info.description,
            logoSrc: info.logoSrc,
            logoBackground: info.logoBackground,
          });
        }
      }
    };
    await Promise.all(Array.from({ length: CONCURRENT_DOOR_LOOKUPS }, worker));
  }

  // --- Editing bookmarks ----------------------------------------------------------------

  private editBookmarks(change: () => void): void {
    change();
    this.bookmarksChanged = true;
  }

  /** Validates and adds a site. Returns a message for the person if it can't be added. */
  private addSite(address: string, name: string): string | null {
    const url = normalizeSiteInput(address);
    if (!url) return "That doesn't look like a web address.";
    if (this.store.has(url)) return 'That site already has a cabin.';
    const custom = !!name.trim();
    const bookmark: Bookmark = { url, title: name.trim() || new URL(url).hostname, ...(custom ? { custom } : {}) };
    const remembered = this.store.add(bookmark);
    this.bookmarksChanged = true;
    this.afterPanelClose = () => {
      // Yours come first, so the newest of yours is the last of them.
      const hut = this.world.huts[this.bookmarks.length - 1].placement;
      const bearing = headingFromDirection(hut.x - this.rig.position.x, hut.z - this.rig.position.z);
      const where = `${bookmark.title}: its cabin is to the ${cardinal(bearing)}`;
      this.hud.flash(remembered ? where : `${where}, but it can't be saved in this browser`, 6000);
    };
    return null;
  }

  /** Validates and applies an edit to a site. Returns a message for the person if it can't be. */
  private updateSite(url: string, address: string, name: string): string | null {
    const next = normalizeSiteInput(address);
    if (!next) return "That doesn't look like a web address.";
    if (next !== url && this.store.has(next)) return 'That site already has a cabin.';
    const current = this.store.list.find((b) => b.url === url);
    const title = name.trim() || new URL(next).hostname;
    // Only a name that was actually changed takes over from the site's own title.
    const custom = !!name.trim() && (current?.custom === true || title !== current?.title);
    this.editBookmarks(() => this.store.update(url, { url: next, title, ...(custom ? { custom } : {}) }));
    return null;
  }

  private closePanelThen(next: () => void | Promise<void>): void {
    this.afterPanelClose = next;
    this.panel.close();
  }

  private async panelClosed(): Promise<void> {
    this.renderer.domElement.focus();
    const next = this.afterPanelClose;
    this.afterPanelClose = null;
    if (this.bookmarksChanged) {
      this.bookmarksChanged = false;
      await this.rebuildWorld();
    }
    if (this.ignoreChanged) {
      this.ignoreChanged = false;
      await this.replanCurrentRoom();
    }
    if (this.villagesChanged) {
      this.villagesChanged = false;
      await this.refreshVillages();
    }
    await next?.();
  }

  /** Redraws the room you're standing in, for when what it should show has changed. */
  private async replanCurrentRoom(): Promise<void> {
    // Whatever was under way finishes first, and may have taken you somewhere else.
    while (this.busy) await this.animate(50, () => undefined);
    const building = this.building;
    if (!building) return;
    const location = this.nav.current;
    const room = location.kind === 'site' ? location.room : 0;
    const pose = this.pose();
    await this.exclusive(() =>
      this.faded(async () => {
        this.enterBuilding(building.url, building.model, room, 'entry');
        this.setPose(pose);
      }),
    );
  }

  /** What the village stands in. See ENVIRONMENTS in scene/environments/catalog for the choices. */
  get environment(): EnvironmentName {
    return this.environmentName;
  }

  /**
   * Moves the village to another environment, rebuilding the world round you where you stand, and
   * remembers the choice for next time. Resolves once the new world is in place.
   */
  async setEnvironment(name: string): Promise<void> {
    if (!isEnvironmentName(name)) throw new Error(`There is no environment called "${name}".`);
    if (name === this.environmentName) return;
    this.environmentName = name;
    saveEnvironmentChoice(this.storage, name);
    await this.rebuildWorld();
  }

  /** How thickly the trees grow, from 0 (none) to 4 (dense). */
  get treeDensity(): TreeDensity {
    return this.treeDensityValue;
  }

  /**
   * Grows more or fewer trees, rebuilding the world round you. Signed in, the account keeps the
   * choice (the settings save it there); otherwise this browser does.
   */
  async setTreeDensity(level: number): Promise<void> {
    if (!isTreeDensity(level)) throw new Error(`Tree density goes from 0 to 4, not ${level}.`);
    if (level === this.treeDensityValue) return;
    this.treeDensityValue = level;
    if (!this.social?.signedIn) saveTreeDensity(this.storage, level);
    await this.rebuildWorld();
  }

  /** How the cabins stand: scattered, or in a wheel. */
  get layout(): VillageLayout {
    return this.layoutName;
  }

  /** Stands the cabins another way, rebuilding the world round you, and remembers the choice. */
  async setLayout(name: string): Promise<void> {
    if (!isVillageLayout(name)) throw new Error(`There is no layout called "${name}".`);
    if (name === this.layoutName) return;
    this.layoutName = name;
    saveLayoutChoice(this.storage, name);
    // Signed in, it's an account setting, kept wherever you sign in next.
    if (this.social?.signedIn) void this.social.setLayout(name).catch((err) => this.hud.flash(`Your cabins moved, but that couldn’t be saved: ${err instanceof Error ? err.message : String(err)}`, 6000));
    await this.rebuildWorld();
  }

  /**
   * Applies a Settings avatar choice immediately, then keeps it. Build/swap happens before any storage write; a failed build leaves the previous avatar (or first person) selected and is reported to both the panel and HUD.
   * Storage failure does not roll back the live avatar; it becomes visit-only and the returned detail is shown in Settings and flashed. Returns the exact shape SocialSections consumes.
   */
  private changeAvatar(choice: import('../scene/avatars/catalog').AvatarId | null): import('./avatarSettings').AvatarSettingsChangeResult {
    // Runtime builds/swaps first; commit writes storage; sync then derives the real camera/visibility; failure/visit-only goes to both Settings (return) and HUD (flash).
    return applyAvatarSelection({ runtime: this.avatarRuntime, storage: this.storage, choice, sync: () => { this.applyAvatarScale(); this.syncAvatarView(); }, flash: (message) => this.hud.flash(message, 6000) });
  }

  private applyAvatarScale(): void {
    const group = this.avatarRuntime?.avatarGroup;
    if (group) group.scale.setScalar(this.avatarScaleValue);
  }

  /** Replaces the landscape to fit the current bookmarks. */
  private async rebuildWorld(): Promise<void> {
    while (this.busy) await this.animate(50, () => undefined);
    // Out of sight, inside a building, there's nothing to fade.
    const fade = this.world.group.visible ? (change: () => Promise<void>) => this.faded(change) : (change: () => Promise<void>) => change();
    await this.exclusive(() =>
      fade(async () => {
        const previous = this.world;
        const wasVisible = previous.group.visible;
        this.scene.remove(previous.group);
        disposeWorld(previous);
        // Only now, with the world they describe: until then the cabins standing are the old list's.
        this.bookmarks = [...this.store.list];
        this.cabins = this.allCabins();
        this.hutTitles = this.cabins.map((b) => b.title);
        this.previewsDone = 0;
        this.world = this.createWorld();
        // If outdoors, movement/boom must see this world immediately. Indoors the current room remains authoritative and its cached podium/decor/rect are untouched.
        if (wasVisible || !this.roomPlan) this.avatarCollisionSpace = worldCollisionSpace(this.world.colliders, this.world.dims.walkRadius);
        if (this.searchCabinState) this.world.searchCabin(this.searchCabinState.style);
        this.showPodium();
        this.world.group.visible = wasVisible;
        this.scene.add(this.world.group);
        this.camera.far = this.world.dims.mountainOuter * 2;
        this.camera.updateProjectionMatrix();
        if (wasVisible) {
          this.setWorldInteractables();
          this.hovered = null;
          // A removal can shift later cabins onto where you're standing.
          this.moveBy(0, 0);
        }
        void this.loadPreviews(this.world);
      }),
    );
  }

  // --- Other villages ------------------------------------------------------------------

  /**
   * The villages beside your own: each feed's latest items and each friend's shared links. The
   * landscape is rebuilt round you to match, unless nothing about them has changed.
   */
  async setOtherVillages(villages: OtherVillage[]): Promise<void> {
    const same = (a: OtherVillage[], b: OtherVillage[]) => JSON.stringify(a) === JSON.stringify(b);
    if (same(villages, this.others)) return;
    this.others = villages.map((village) => ({ ...village, cabins: [...village.cabins] }));
    await this.rebuildWorld();
  }

  /** Fetches each feed's latest and each friend's shared links, and puts up their villages. */
  async refreshVillages(): Promise<void> {
    if (!this.social) return;
    const { clusters, errors } = await this.social.clusters();
    if (errors.length) console.warn('Some villages could not be fetched:', errors);
    // A village that couldn't be fetched just now keeps what it had, rather than vanishing.
    const fetched = clusters.map(villageOf);
    const failed = new Set(errors.map((error) => `${error.kind}:${error.id}`));
    const kept = this.others.filter((village) => failed.has(village.key) && !fetched.some((f) => f.key === village.key));
    const order = [...this.social.feeds.map((feed) => `feed:${feed.id}`), ...this.social.friends.map((friend) => `friend:${friend.id}`)];
    const villages = [...fetched, ...kept].sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key));
    await this.setOtherVillages(villages);
  }

  /** The villages there are to jump to, yours first. */
  get places(): { key: string; title: string }[] {
    return this.world.land.clusters.map((cluster) => ({ key: cluster.key, title: cluster.title }));
  }

  /** Fades across to another village's clearing, facing its first cabin. */
  async jumpTo(key: string): Promise<void> {
    const cluster = this.world.land.clusters.find((c) => c.key === key);
    if (!cluster) return;
    if (key === 'home') {
      await this.travelTo(SPAWN);
    } else {
      const { x, z, facing } = cluster.arrival;
      await this.travelTo({ x, z, yaw: Math.atan2(-(facing.x - x), -(facing.z - z)) });
    }
    this.hud.flash(cluster.kind === 'home' ? 'Your cabins' : cluster.title, 2500);
  }

  /** The list of places to go, when there's anywhere other than your own cabins. */
  private openPlaces(): void {
    if (this.renderer.xr.isPresenting || this.openOverlay || this.world.land.clusters.length < 2) return;
    this.releaseEverything();
    if (this.pointerLocked()) document.exitPointerLock();
    this.placesPanel.open();
  }

  /**
   * Puts the controls away for a clear view, leaving a small arrow at the top right to bring them
   * back; the name and the help line go with them. The keys work either way.
   */
  private setHudHidden(hidden: boolean): void {
    this.hud.setCollapsed(hidden);
    for (const id of ['brand', 'help']) document.getElementById(id)?.classList.toggle('hud-away', hidden);
    this.hovered = null;
  }

  /** Whether this person wants the line of keyboard help, kept with their account or in this browser. */
  private helpWanted(): boolean {
    try {
      return this.storage?.getItem(HELP_KEY) !== 'hidden';
    } catch {
      return true;
    }
  }

  private setHelpWanted(shown: boolean): void {
    try {
      if (shown) this.storage?.removeItem(HELP_KEY);
      else this.storage?.setItem(HELP_KEY, 'hidden');
    } catch {
      // Not kept: it lasts this visit.
    }
    const help = document.getElementById('help');
    if (help) help.hidden = !config().hud.help || !shown;
  }

  /** The landscape, friends and feeds. */
  private openSettings(): void {
    if (!this.settingsPanel || this.renderer.xr.isPresenting || this.openOverlay) return;
    this.releaseEverything();
    if (this.pointerLocked()) document.exitPointerLock();
    this.settingsPanel.open();
  }

  /** Opens the on-screen guide without leaving held keys or a captured mouse behind it. */
  private openGuide(): void {
    if (this.renderer.xr.isPresenting || this.openOverlay) return;
    this.releaseEverything();
    if (this.pointerLocked()) document.exitPointerLock();
    this.splash.open();
  }

  /** Whichever panel is open over the view, if any. */
  private get openOverlay(): { close(): void } | null {
    return [this.panel, this.placesPanel, this.settingsPanel].find((panel) => panel?.isOpen) ?? null;
  }

  // --- Moving to places -----------------------------------------------------------------

  /** A pose just outside a cabin's door, looking at it. */
  private poseAtDoor(hut: HutPlacement): Pose {
    const dx = hut.x - hut.doorstep.x;
    const dz = hut.z - hut.doorstep.z;
    const length = Math.hypot(dx, dz) || 1;
    return {
      x: hut.doorstep.x - (dx / length) * MOVE_TO_DISTANCE,
      z: hut.doorstep.z - (dz / length) * MOVE_TO_DISTANCE,
      yaw: Math.atan2(-dx, -dz),
    };
  }

  /** Fades across to somewhere in the landscape, leaving any building you're inside. */
  private async travelTo(pose: Pose): Promise<void> {
    this.lastTrailCommit = null; // Landscape travel is not an arrival commit.
    while (this.busy) await this.animate(50, () => undefined);
    await this.exclusive(() =>
      this.faded(async () => {
        if (this.nav.depth > 0) this.nav.home();
        this.showWorld(pose);
        // Standing further back can put you among other cabins.
        this.moveBy(0, 0);
      }),
    );
  }

  private async moveToCabin(url: string): Promise<void> {
    const index = this.bookmarks.findIndex((b) => b.url === url);
    const hut = this.world.huts[index];
    if (!hut) return;
    if (this.world.hiddenHuts.has(index)) {
      this.hud.flash(`${this.hutTitles[index]} turns HyperSpace away, so it has no cabin`, 5000);
      return;
    }
    await this.travelTo(this.poseAtDoor(hut.placement));
    this.hud.flash(this.hutTitles[index], 3000);
  }

  // --- Search ---------------------------------------------------------------------------

  /** A real text field behind the podium's box, for typing, pasting and moving the caret. */
  /** Hidden but real fields, so typing/*IME/selection in a room use the browser's own editing. */
  /** Puts the browser's caret in a form's text control, with the field labelled for assistive tech. */
  private focusFormText(form: FormController, formId: string, controlId: string): void {
    const f = form.getForm(formId); const control = f && form.getControl(f, controlId); const state = f?.runtime?.controls[controlId];
    if (!f || !control || !state || state.disabled || control.readOnly) return;
    // One field at a time, across forms and across desktop/headset entry modes. This commits nothing by itself;
    // text already lives in the form controller until Done, Enter, blur or submission performs its change behaviour.
    this.leaveFormEditing(true);
    // Headset: no system keyboard, so editing is delegated to the HUD and (where there is no DOM overlay) the podium's painted keys.
    if (this.renderer.xr.isPresenting || this.headsetTextEntryOverride) {
      form.setFocus(formId, controlId, Array.isArray(state.value) ? 0 : state.value.length, true);
      if (f.runtime) f.runtime.keyboardLayer = 'letters';
      this.room?.repaintForms();
      this.refreshHudKeyboard();
      return;
    }
    this.keys.clear(); this.releaseAllHudButtons(); this.dragging = false;
    if (this.pointerLocked()) document.exitPointerLock();
    const area = control.tag === 'textarea';
    const entry = area ? this.formTextarea : this.formInput;
    this.formTextarea.hidden = !area; this.formInput.hidden = area;
    if (area) {
      const ta = this.formTextarea;
      ta.rows = Math.min(6, Math.max(2, control.rows ?? 3));
      ta.cols = Math.min(80, Math.max(12, control.cols ?? 32));
      if (control.maxLength != null) ta.maxLength = control.maxLength; else ta.removeAttribute('maxlength');
      ta.value = typeof state.value === 'string' ? state.value : '';
    } else {
      const input = this.formInput;
      input.type = 'text';
      if (control.maxLength != null) input.maxLength = control.maxLength; else input.removeAttribute('maxlength');
      input.inputMode = inputModeFor(control.type);
      input.autocomplete = (control.autocomplete || 'off') as HTMLInputElement['autocomplete'];
      input.value = typeof state.value === 'string' ? state.value : '';
    }
    entry.setAttribute('aria-label', `${control.label}${control.required ? ', required' : ''}. ${f.label} form.`);
    this.formEntry = { formId, controlId, area };
    entry.focus();
    const length = entry.value.length;
    try { entry.setSelectionRange(length, length); } catch { /* Some field types refuse selection; text ones don't. */ }
    form.setFocus(formId, controlId, length, false);
    this.room?.repaintForms();
    this.refreshHudKeyboard();
  }

  /** The text field the HUD keyboard should be showing, if any: the hidden desktop field, else a headset typing layer. */
  private hudKeyboardField(): { form: FormBlock; control: FormControl; state: NonNullable<FormBlock['runtime']>['controls'][string]; caret?: number; layer?: unknown } | null {
    const controller = this.forms; if (!controller) return null;
    const entry = this.formEntry;
    if (entry) {
      const form = controller.getForm(entry.formId); const control = form && controller.getControl(form, entry.controlId); const state = form?.runtime?.controls[entry.controlId];
      if (!form || !control || !state || !isFormTextControl(control)) return null;
      return { form, control, state, caret: form.runtime?.caret, layer: form.runtime?.keyboardLayer };
    }
    if (!(this.renderer.xr.isPresenting || this.headsetTextEntryOverride)) return null;
    for (const form of controller.forms.values()) {
      if (!form.runtime?.keyboard || !form.runtime.focus) continue;
      const control = form.controls.find((candidate) => candidate.id === form.runtime!.focus); const state = control && form.runtime.controls[control.id];
      if (control && state && isFormTextControl(control)) return { form, control, state, caret: form.runtime.caret, layer: form.runtime.keyboardLayer };
    }
    return null;
  }

  /** Paints the HUD keyboard from the form controller's live state, or hides it when editing is over. */
  private refreshHudKeyboard(): void {
    const current = this.hudKeyboardField();
    if (!current) this.hudOverlay.hideKeyboard();
    else {
      const model = hudKeyboardModel(current.form.label, current.control, current.state, current.caret, current.layer);
      if (model) this.hudOverlay.showKeyboard(model);
      else this.hudOverlay.hideKeyboard();
    }
    this.syncHelpVisibility();
  }

  /** The keyboard help is keyboard shortcuts, not typing keys; keep it from showing through/around the HUD keyboard. */
  private syncHelpVisibility(): void {
    const help = document.getElementById('help'); if (!help) return;
    help.hidden = this.hudOverlay.keyboardVisible || !config().hud.help || !this.helpWanted();
  }

  /** After room-affecting form work, keep the HUD editing surfaces and development report true to it. */
  private refreshFormEditingViews(): void {
    this.room?.repaintForms();
    this.refreshHudKeyboard();
    this.refreshDevelopmentPanel();
  }

  /** Current cabin as the development overlay sees it, including packets supplied by Stream A if present. */
  private developmentBuilding(): ({ url: string; model: SiteModel & { source?: unknown }; formsModel: SiteModel; plan?: BuildingPlan & { intelligence?: unknown } }) | null {
    return this.building;
  }

  /** Re-renders only an open decisions panel; a source document is fixed for the cabin's lifetime. */
  private refreshDevelopmentPanel(): void {
    if (this.hudOverlay.developmentPanel !== 'decisions') return;
    this.hudOverlay.setDecisions(decisionView(this.developmentBuilding(), this.ignoreRules.list));
  }

  private formEntryChanged(): void {
    const entry = this.formEntry; if (!entry || !this.forms) return;
    const el = entry.area ? this.formTextarea : this.formInput;
    this.forms.setText(entry.formId, entry.controlId, el.value, el.selectionStart ?? el.value.length);
    this.refreshHudKeyboard();
  }

  private formEntryFocusChanged(focused: boolean): void {
    const entry = this.formEntry; if (!entry || !this.forms) return;
    if (focused) { this.refreshHudKeyboard(); return; }
    // Focus can move directly from one podium field into another; the new field already owns editing/state.
    if (this.formEntry !== entry) return;
    this.forms.setFocus(entry.formId, undefined);
    void this.forms.commitText(entry.formId, entry.controlId).finally(() => {
      this.room?.repaintForms();
      this.refreshDevelopmentPanel();
    });
    this.formEntry = undefined;
    this.refreshHudKeyboard();
  }

  private formEntryKeydown(event: KeyboardEvent): void {
    event.stopPropagation();
    if (event.key === 'Escape') { event.preventDefault(); (event.currentTarget as HTMLElement | null)?.blur(); return; }
    if (event.key !== 'Enter' || event.isComposing || this.formEntry?.area) return;
    event.preventDefault();
    const entry = this.formEntry; if (!entry) return;
    (event.currentTarget as HTMLElement | null)?.blur();
    void this.submitForm(entry.formId);
  }

  private createFormEntries(container: HTMLElement): { input: HTMLInputElement; textarea: HTMLTextAreaElement } {
    const input = document.createElement('input');
    input.id = 'form-entry';
    input.autocomplete = 'off';
    input.spellcheck = false;
    const textarea = document.createElement('textarea');
    textarea.id = 'form-entry-textarea';
    textarea.autocomplete = 'off';
    textarea.spellcheck = false;
    input.hidden = true; textarea.hidden = true;
    for (const el of [input, textarea] as const) {
      el.tabIndex = -1;
      for (const type of ['input', 'keyup', 'select']) el.addEventListener(type, () => this.formEntryChanged());
      el.addEventListener('focus', () => this.formEntryFocusChanged(true));
      el.addEventListener('blur', () => this.formEntryFocusChanged(false));
      el.addEventListener('keydown', (event) => this.formEntryKeydown(event as KeyboardEvent));
      container.append(el);
    }
    return { input, textarea };
  }

  private createSearchInput(container: HTMLElement): HTMLInputElement {
    const input = document.createElement('input');
    input.id = 'search-input';
    input.setAttribute('aria-label', 'Search the web');
    input.autocomplete = 'off';
    input.spellcheck = false;
    input.maxLength = 200;
    for (const type of ['input', 'keyup', 'focus', 'blur', 'select']) input.addEventListener(type, () => this.showPodium());
    input.addEventListener('keydown', (event) => {
      // Typing is for this box alone. Enter in particular would otherwise go on to press what's aimed at.
      event.stopPropagation();
      if (event.key === 'Enter') {
        event.preventDefault();
        input.blur();
        void this.search();
      } else if (event.key === 'Escape') {
        input.blur();
      }
    });
    container.append(input);
    return input;
  }

  private get typingSearch(): boolean {
    return document.activeElement === this.searchInput;
  }

  private get typingForm(): boolean {
    const active = document.activeElement;
    return active === this.formInput || active === this.formTextarea;
  }

  private showPodium(): void {
    const input = this.searchInput;
    this.world.podium.show({
      text: input.value,
      caret: this.typingSearch ? (input.selectionStart ?? input.value.length) : null,
      ...(this.searchStatus ? { status: this.searchStatus } : {}),
    });
  }

  private focusSearch(): void {
    if (this.renderer.xr.isPresenting) return;
    this.keys.clear();
    this.releaseAllHudButtons();
    this.dragging = false;
    if (this.pointerLocked()) document.exitPointerLock();
    this.searchInput.focus();
    this.searchInput.setSelectionRange(this.searchInput.value.length, this.searchInput.value.length);
  }

  private pressSearchKey(key: string): void {
    if (key === SUBMIT) {
      this.searchInput.blur();
      void this.search();
      return;
    }
    if (key !== BOX) this.searchInput.value = applyFaceKey(this.searchInput.value, key);
    this.focusSearch();
    this.showPodium();
  }

  private async search(): Promise<void> {
    const query = this.searchInput.value.trim();
    if (!query || this.searching) return;
    this.searching = true;
    this.searchStatus = 'Searching…';
    this.showPodium();
    this.hud.flash(`Searching for ${query}…`, 30_000);
    try {
      const url = searchUrl(query);
      const model = await this.previewSites.get(url);
      this.placeSearchCabin(query, model.description, true);
      const hut = this.world.existingSearchCabin()?.placement;
      const bearing = hut ? ` to the ${cardinal(headingFromDirection(hut.x - this.rig.position.x, hut.z - this.rig.position.z))}` : '';
      this.hud.flash(`Results for ${query}: the new cabin${bearing}`, 6000);
    } catch (err) {
      console.warn('Search failed:', err);
      this.hud.flash(err instanceof SiteLoadError ? err.message : "The search didn't work", 6000);
    } finally {
      this.searching = false;
      this.searchStatus = undefined;
      this.showPodium();
    }
  }

  /** Puts the results of a search in the cabin. It rises into view, unless it was already there. */
  private placeSearchCabin(query: string, detail: string | undefined, rise: boolean): void {
    const look = searchCabinLook(query, detail);
    this.searchCabinState = { url: searchUrl(query), query, ...(detail ? { detail } : {}), style: look.door };
    const hut = this.world.searchCabin(look.door);
    hut.setPalette(look.accent, look.pageBackground);
    if (rise) {
      void this.animate(CABIN_RISE_MS, (t) => {
        hut.group.position.y = CABIN_RISE_FROM * (1 - t) ** 3;
      });
    }
    if (this.world.group.visible) this.setWorldInteractables();
  }

  private openPanel(): void {
    if (this.renderer.xr.isPresenting || this.openOverlay) return;
    this.releaseEverything();
    if (this.pointerLocked()) document.exitPointerLock();
    this.panel.open();
  }

  /** Takes away the cabins of sites known to turn us away. */
  private hideRefused(world: World): void {
    this.cabins.forEach((bookmark, index) => {
      if (this.refused.has(bookmark.url)) world.hideHut(index);
    });
  }

  /** A site has turned us away: its cabin goes, and the bookmarks list says why. */
  private refuse(world: World, index: number, url: string): void {
    // The url comes with it, as the bookmarks may have changed since the world was built.
    this.refused.add(url);
    if (world !== this.world) return;
    world.hideHut(index);
    this.setWorldInteractables();
    if (this.panel.isOpen) this.panel.refresh();
  }

  private setWorldInteractables(): void {
    const shown = this.world.huts.flatMap((hut, index) => (this.world.hiddenHuts.has(index) ? [] : [{ hut, index }]));
    this.interactables = shown.map(({ hut, index }) => ({
      mesh: hut.door.hitTarget,
      door: hut.door,
      resolve: () => ({
        label: `${this.hutTitles[index]} — ${this.cabins[index].url}`,
        action: { type: 'open', url: this.cabins[index].url },
      }),
    }));
    this.interactables.push(this.world.podium.interactable);
    for (const sign of this.world.signs) {
      this.interactables.push({ mesh: sign.mesh, resolve: () => ({ label: sign.label, action: { type: 'jump', cluster: sign.cluster } }) });
    }
    const cabin = this.world.existingSearchCabin();
    this.occluders = [...shown.map(({ hut }) => hut), ...(cabin ? [cabin] : [])].flatMap((hut) => hut.solid);
    const results = this.searchCabinState;
    if (cabin && results) {
      this.interactables.push({
        mesh: cabin.door.hitTarget,
        door: cabin.door,
        resolve: () => ({ label: results.style.title, action: { type: 'open', url: results.url } }),
      });
    }
  }

  // --- Navigation -----------------------------------------------------------------------

  private animate(duration: number, step: (t: number) => void): Promise<void> {
    return new Promise((done) => {
      this.tweens.push({ start: -1, duration, step, done });
    });
  }

  private fadeTo(from: number, to: number): Promise<void> {
    return this.animate(FADE_MS, (t) => this.hud.setFade(from + (to - from) * t));
  }

  /** Fades out for a change and always fades back in. */
  private async faded(change: () => Promise<void>): Promise<void> {
    await this.fadeTo(0, 1);
    try {
      await change();
    } finally {
      await this.fadeTo(1, 0);
    }
  }

  /** Runs one navigation at a time. Input arriving meanwhile is ignored. */
  private async exclusive(work: () => Promise<void>): Promise<void> {
    if (this.busy) return;
    this.busy = true;
    try {
      await work();
    } finally {
      this.busy = false;
    }
  }

  private perform(hit: RayHit): void {
    const { action } = hit.resolved;
    if (this.busy) return;
    if (action.type === 'searchKey') {
      this.pressSearchKey(action.key);
      return;
    }
    if (action.type === 'open') void this.openPage(action.url, hit.interactable);
    else if (action.type === 'back') void this.goBack(hit.interactable);
    else if (action.type === 'home') void this.goHome(hit.interactable);
    else if (action.type === 'jump') void this.jumpTo(action.cluster);
    else if (action.type === 'formControl') void this.activateFormControl(action);
    else void this.switchRoom(action.index, action.arrive, hit.interactable);
  }

  /** Opens what a podium control does, without sending anything until an actual submit/click. */
  private async activateFormControl(action: { formId: string; controlId: string; kind: string; optionIndex?: number; key?: string }): Promise<void> {
    const building = this.building; const controller = this.forms;
    if (!building || !controller || this.busy) return;
    const form = controller.getForm(action.formId); const control = form && controller.getControl(form, action.controlId);
    const state = form?.runtime?.controls[action.controlId];
    if (!form || !control || !state || state.disabled || control.disabled || control.readOnly) return;
    // Only text editing keeps a typing focus. Anything else releases it, so a clicked checkbox/button
    // cannot leave a caret or typing layer on a field the room is no longer editing.
    if (action.kind !== 'text' && action.kind !== 'key') this.leaveFormEditing();
    if (action.kind === 'text') {
      this.focusFormText(controller, action.formId, action.controlId);
      return;
    }
    if (action.kind === 'key' && action.key) {
      await this.performFormKey(building, controller, action.formId, action.controlId, action.key);
      return;
    }
    if (action.kind === 'choice' || action.kind === 'option' || action.kind === 'select') {
      await controller.changeControl(action.formId, action.controlId, action.kind, action.optionIndex);
      this.room?.repaintForms();
      return;
    }
    if (action.kind === 'reset') {
      this.busy = true;
      try { await controller.reset(action.formId, action.controlId); }
      finally { this.busy = false; }
      this.leaveFormEditing();
      this.room?.repaintForms();
      return;
    }
    if (control.buttonType === 'button') {
      await this.clickPlainButton(action.formId, action.controlId);
      return;
    }
    await this.submitForm(action.formId, action.controlId);
  }

  /** A HUD keyboard key, pressed while the hidden field may still hold focus and a selection. */
  private async pressHudKeyboardKey(key: string): Promise<void> {
    const building = this.building; const controller = this.forms;
    const current = this.hudKeyboardField();
    if (!building || !controller || !current || this.busy) return;
    const entry = this.formEntry;
    // Physical typing may have moved the caret without touching the controller yet; start from the live field.
    if (entry) this.formEntryChanged();
    try {
      await this.performFormKey(building, controller, current.form.id, current.control.id, key);
    } catch (err) {
      console.error('HUD keyboard key failed', err);
      this.hud.flash('That key could not be applied. Your entries are still on the form.', 5000);
    }
    // Put the field back where the controller put its caret, unless this key finished/submitted editing.
    if (this.building !== building || this.forms !== controller || !this.formEntry || this.formEntry.formId !== current.form.id || this.formEntry.controlId !== current.control.id) return;
    const form = controller.getForm(current.form.id); const state = form?.runtime?.controls[current.control.id];
    if (!form || !state || !form.runtime || form.runtime.focus !== current.control.id) return;
    const el = this.formEntry.area ? this.formTextarea : this.formInput;
    const value = typeof state.value === 'string' ? state.value : '';
    if (el.value !== value) el.value = value;
    const caret = Math.max(0, Math.min(value.length, form.runtime.caret ?? value.length));
    try { el.setSelectionRange(caret, caret); } catch { /* Text-entry controls accept a selection. */ }
    this.refreshHudKeyboard();
  }

  /**
   * One typing action, from the podium's painted keys or the HUD keyboard. This is the only path both
   * use, so they cannot drift on caret movement, layers, length limits, Enter in a textarea, or submission.
   */
  private async performFormKey(
    building: { url: string; model: SiteModel; formsModel: SiteModel; plan: BuildingPlan; controller: FormController | null },
    controller: FormController,
    formId: string,
    controlId: string,
    key: string,
  ): Promise<void> {
    if (this.building !== building || this.forms !== controller || this.busy) return;
    const effect = controller.typeKey(formId, controlId, key);
    if (effect === 'submit') {
      // The key remains in form state, but typing focus ends before the request, exactly as Tab/Enter does on the web.
      this.leaveFormEditing(true);
      await controller.commitText(formId, controlId);
      if (this.building !== building || this.forms !== controller || this.busy) return;
      await this.submitForm(formId);
      this.refreshFormEditingViews();
      return;
    }
    if (effect === 'done') {
      this.leaveFormEditing(true);
      await controller.commitText(formId, controlId);
    }
    if (this.building === building && this.forms === controller) this.refreshFormEditingViews();
  }

  private async clickPlainButton(formId: string, controlId: string): Promise<void> {
    const building = this.building; const controller = this.forms; if (!building || !controller || this.busy) return;
    this.busy = true;
    const use = captureTrailUse(building, controller, this.nav.revision, this.nav.current, formId);
    try {
      const outcome = await controller.clickButton(formId, controlId);
      await this.finishFormWork(building, outcome, formId, use);
    } finally {
      this.busy = false;
    }
  }

  /**
   * One trail-commit path for every successful arrival, immediately before the new building is built.
   *
   * Link/cabin/search/poster/hatch/door/form navigations use `entry`; an Ajax reply shown as the page uses
   * `replacement`. Failed prefetches, validation/declined confirmation, client-stay and classified GET outcomes never call it.
   * The URL is the model actually entered (final redirect/response), never merely the href asked for, except when no model is supplied.
   * The leaving pose is captured here, before teardown, and matters only for a push; reset/replace start the destination afresh.
   * A captured form context is honored only while the same room/controller and trail revision are still current; otherwise the
   * navigation still succeeds but is committed without a stamp, as an ordinary arrival rather than a repeated-form replacement.
   */
  private commitTrailArrival(input: {
    mode: 'entry' | 'replacement';
    requestedUrl?: string;
    enteredUrl: string;
    title?: string;
    use?: TrailUseContext;
    preservePlace?: boolean;
    freshArrival?: boolean;
  }): TrailCommitResult | null {
    const resolved = resolveTrailUse(input.use, this.building, this.forms, this.nav.revision, this.nav.current);
    // A form-caused Ajax replacement must not inherit an old stamp when its own use cannot be trusted. Ordinary entries simply have no stamp.
    const form = input.mode === 'replacement' && input.use?.intended && !resolved ? null : resolved;
    const leavingFrom = this.pose();
    const title = input.title;
    const result = input.mode === 'entry'
      ? this.nav.commitNavigation({
          ...(input.requestedUrl !== undefined ? { requestedUrl: input.requestedUrl } : {}),
          enteredUrl: input.enteredUrl,
          leavingFrom,
          ...(title ? { title } : {}), // Absent title clears an old crumb on reset/replace; push with none simply has none.
          ...(form ? { form } : {}),
        })
      : this.nav.replaceCurrent(input.enteredUrl, title, form, {
          ...(input.preservePlace ? { preservePlace: true } : {}),
          ...(input.freshArrival ? { freshArrival: true } : {}),
        });
    if (!result) {
      // The landscape-rooted trail and usable URL are App invariants; if they are ever broken, keep the old room rather than enter an untracked page.
      this.hud.flash('Could not put this page on the trail, so it wasn’t entered.', 8000);
      return null;
    }
    const entry = result.entries[result.index];
    this.lastTrailCommit = {
      action: result.action,
      index: result.index,
      depth: result.depth,
      url: result.location.kind === 'site' ? result.location.url : 'world',
      ...(entry?.form ? { form: { sourceKey: entry.form.sourceKey, signature: entry.form.signature, ...(entry.form.occurrence ? { occurrence: entry.form.occurrence } : {}) } } : {}),
    };
    return result;
  }

  /**
   * Builds the building for an arrival already committed, or deliberately handles failure.
   *
   * Commit happens first because destination doors/back labels depend on the resulting trail. If room construction then throws,
   * the trail remains committed (the site response is a real arrival), the old room is already gone, and App falls back to the landscape
   * with a visible flash instead of leaving a half-built room or resurrecting the old entry/pose. This is the original swapBuilding failure policy,
   * now shared by link and form arrivals and covered by tests.
   */
  private enterCommittedBuilding(
    url: string,
    model: SiteModel,
    result: TrailCommitResult,
    preservePlace: boolean,
    place: { pose: (Pose & { pitch: number }) | null; room: number } | undefined,
    outcome: Extract<FormOutcome, { kind: 'refresh' }> | undefined,
  ): boolean {
    // A reset is an arrival at an earlier page/current page afresh; even an Ajax refresh must not carry the discarded place onto it.
    const preserve = preservePlace && result.action !== 'reset';
    const beforePose = this.roomPlan ? { ...this.pose(), pitch: this.pitch } : null;
    const beforeRoom = this.roomPlan?.index ?? 0;
    try {
      if (this.failNextBuildingForTest) {
        this.failNextBuildingForTest = false;
        throw new Error('Injected building failure for trail-arrival test');
      }
      this.enterBuilding(url, model, preserve ? (place?.room ?? beforeRoom) : 0, 'entry');
      if (preserve) {
        const pose = place?.pose ?? beforePose;
        if (pose) {
          this.setPose(pose);
          this.pitch = pose.pitch;
          this.applyOrientation();
        }
        this.nav.goToRoom(this.roomPlan?.index ?? 0);
      }
      // A reset reaches a different/fresh entry, so an outcome captured on the discarded page must not seed its form/runtime.
      if (outcome && result.action !== 'reset') this.seedFormOutcome(outcome);
      return true;
    } catch (err) {
      this.hud.flash(`The trail reached this page, but the room couldn’t be built: ${err instanceof Error ? err.message : String(err)}`, 10000);
      this.showWorld();
      // Keep lastTrailCommit: it is the fact of the committed arrival, while worldVisible/location expose the failure fallback.
      console.error('Could not build room for trail arrival:', err);
      return false;
    }
  }

  /** The full submit path, with the room accepting only one form job at a time. */
  private async submitForm(formId: string, submitterId?: string): Promise<void> {
    const building = this.building; const controller = this.forms; if (!building || !controller || this.busy) return;
    // Submitting ends typing for every entry path, not just HUD Enter: the request owns the field now.
    this.leaveFormEditing(true);
    this.busy = true;
    // Capture the authored logical form and trail tip before awaiting site behaviour; values/tokens/submitter never enter this stamp.
    const use = captureTrailUse(building, controller, this.nav.revision, this.nav.current, formId);
    try {
      const outcome = await controller.submit(formId, submitterId);
      await this.finishFormWork(building, outcome, formId, use);
    } finally {
      this.busy = false;
    }
  }

  /** Carries out what a submitted/clicked form asks for, unless the room has been left meanwhile. */
  private async finishFormWork(building: { url: string; model: SiteModel; formsModel: SiteModel; plan: BuildingPlan; controller: FormController | null }, outcome: FormOutcome, formId: string, use: TrailUseContext): Promise<void> {
    if (this.building !== building) return;
    this.clearFormCaches(building, outcome, formId);
    switch (outcome.kind) {
      case 'navigate':
        // A form GET must read the results now, never reuse a room from an earlier identical URL.
        this.sites.invalidate(outcome.url);
        await this.finishFormNavigation(building, outcome.url, formId, use);
        return;
      case 'enter-page':
        await this.enterFetchedPage(building, outcome.page, use, outcome.message);
        return;
      case 'refresh':
        await this.refreshBuilding(building, use, outcome);
        return;
      case 'replace-page':
        await this.replaceBuildingWithPage(building, outcome.page, use, outcome.message);
        return;
      default:
        this.refreshFormEditingViews();
        return;
    }
  }

  private async finishFormNavigation(
    building: { url: string; model: SiteModel; formsModel: SiteModel; plan: BuildingPlan; controller: FormController | null },
    target: string,
    formId: string,
    use: TrailUseContext,
  ): Promise<void> {
    const loading = this.sites.get(target);
    loading.catch(() => undefined);
    this.hud.flash('Loading…', 30_000);
    let model: SiteModel;
    try {
      model = await loading;
    } catch (err) {
      if (this.building !== building || this.forms !== building.controller) return;
      console.warn(`Could not open ${target}:`, err);
      this.stayAfterFormNavigation(building, formId, formNavigationFailureMessage(err), true);
      return;
    }
    if (this.building !== building || this.forms !== building.controller) return;
    let decision: ReturnType<typeof classifyFormNavigationOutcome>;
    try {
      const visible = applyIgnoreRules(model, this.ignoreRules.list);
      decision = classifyFormNavigationOutcome(building.formsModel, visible);
    } catch (err) {
      console.error('Could not read the page for this form:', err);
      this.stayAfterFormNavigation(building, formId, 'The site answered, but the response could not be displayed. Your entries are still on the form.', true);
      return;
    }
    if (decision.kind === 'enter') {
      await this.visitSite(target, undefined, Promise.resolve(model), use);
      return;
    }
    this.stayAfterFormNavigation(building, formId, decision.message, false);
  }

  private stayAfterFormNavigation(
    building: { url: string; model: SiteModel; formsModel: SiteModel; plan: BuildingPlan; controller: FormController | null },
    formId: string,
    message: string,
    flashWarning: boolean,
  ): void {
    if (this.building !== building || this.forms !== building.controller) return;
    const form = this.forms?.getForm(formId);
    if (form?.runtime) {
      form.runtime.status = 'error';
      form.runtime.message = message;
    }
    this.room?.repaintForms();
    this.hud.flash(message, flashWarning ? 10_000 : 9_000);
  }

  /** Pages visited before a submitting form are stale afterwards, even Back later. */
  private clearFormCaches(building: { formsModel: SiteModel }, outcome: FormOutcome, formId: string): void {
    const form = building.formsModel.blocks.find((b) => b.kind === 'form' && b.id === formId) as FormBlock | undefined;
    const status = form?.runtime?.status;
    const likelySent = outcome.kind !== 'stay'
      || status === 'error' || status === 'success' || status === 'client';
    if (likelySent) {
      // A basket count can appear in titles/doors anywhere on the site, not just this page.
      this.sites.clear();
      this.previewSites.clear();
      this.pageInfo.clear();
    }
  }

  /** Real guarded site request, used through the app's same-origin endpoint. */
  private async siteRequest(request: SiteRequest): Promise<SiteResponse> {
    const response = await fetch('/api/site-request', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', [SITE_JAR_HEADER]: this.jarTokenValue },
      body: JSON.stringify(request),
    });
    const text = await response.text();
    let data: unknown = null;
    try { data = text ? JSON.parse(text) : null; } catch { /* non-JSON server failure */ }
    if (!response.ok) {
      const message = data && typeof data === 'object' && 'error' in data ? String((data as { error: unknown }).error) : text.slice(0, 300).trim();
      throw new Error(message || `The site request failed with ${response.status}`);
    }
    return data as SiteResponse;
  }

  /** Before sending a form somewhere other than the page's own site, make the user say so twice. */
  private confirmFormAction(form: FormBlock, action: string, submitter: FormControl | undefined): boolean {
    const page = new URL(this.forms?.forms.get(form.id)?.action ?? this.building?.model.url ?? action, this.building?.model.url ?? action);
    const target = new URL(action, this.building?.model.url ?? action);
    // Compare against the page the form came from, not its action (which may itself be remote).
    const from = new URL(this.building?.model.url ?? page.href);
    if (target.origin === from.origin) return true;
    const key = `${form.id}|${submitter?.id ?? ''}|${target.href}|${form.method}`;
    const now = Date.now();
    const until = this.formConfirmations.get(key) ?? 0;
    if (until > now) {
      this.formConfirmations.delete(key);
      return true;
    }
    this.formConfirmations.set(key, now + 15000);
    const host = target.host;
    form.runtime!.status = 'validation';
    form.runtime!.message = `This form sends to ${host}, not ${from.host}. Activate ${submitter?.label ?? 'the submit button'} again within 15 seconds to confirm.`;
    this.room?.repaintForms();
    return false;
  }

  /** A full-page response to a form POST: lay it out as the next building, not as Ajax. */
  private async enterFetchedPage(building: { url: string; model: SiteModel }, page: FetchedPage, use: TrailUseContext, message?: string): Promise<void> {
    try {
      const model = await loadFetchedPage(page, this.jarFetch);
      await this.swapBuilding(building, model, page.finalUrl, 'push', false, undefined, use, message);
    } catch (err) {
      this.formLoadFailed(building, err, 'The site answered, but the response could not be displayed.');
    }
  }

  /** An Ajax reply that is itself a whole page. Show it without inventing a history entry. */
  private async replaceBuildingWithPage(building: { url: string; model: SiteModel }, page: FetchedPage, use: TrailUseContext, message?: string): Promise<void> {
    try {
      const model = await loadFetchedPage(page, this.jarFetch);
      await this.swapBuilding(building, model, page.finalUrl, 'replace', false, undefined, use, message, undefined, true);
    } catch (err) {
      this.formLoadFailed(building, err, 'The site answered, but the response could not be displayed.');
    }
  }

  /** After an Ajax/204 mutation, read the page again with GET, never replay the POST. */
  private async refreshBuilding(building: { url: string; model: SiteModel }, use: TrailUseContext, outcome: Extract<FormOutcome, { kind: 'refresh' }>): Promise<void> {
    const pose = this.roomPlan ? { ...this.pose(), pitch: this.pitch } : null;
    const room = this.roomPlan?.index ?? 0;
    try {
      const model = await this.sites.get(building.model.url);
      await this.swapBuilding(building, model, building.model.url, 'replace', true, { pose, room }, use, outcome.message, outcome);
    } catch (err) {
      this.formLoadFailed(building, err, `The form finished, but this page could not be refreshed${err instanceof Error && err.message ? `: ${err.message}` : ''}. Check the site before sending it again.`, outcome);
    }
  }

  /** Shared building swap for form responses/refreshes. Loads first, then commits the trail, then that arrival's room. */
  private async swapBuilding(
    building: { url: string; model: SiteModel },
    model: SiteModel,
    url: string,
    navMode: 'push' | 'replace',
    preservePlace: boolean,
    place: { pose: (Pose & { pitch: number }) | null; room: number } | undefined,
    use: TrailUseContext,
    message?: string,
    outcome?: Extract<FormOutcome, { kind: 'refresh' }>,
    freshArrival = false,
  ): Promise<void> {
    if (this.building !== building) return;
    // Commit before teardown: planBuilding uses the resulting previous crumb for the back door and the actual entry index.
    const result = this.commitTrailArrival({
      mode: navMode === 'push' ? 'entry' : 'replacement',
      requestedUrl: url,
      enteredUrl: url,
      ...(model.problem ? {} : model.title ? { title: model.title } : {}),
      use,
      ...(preservePlace ? { preservePlace: true } : {}),
      ...(freshArrival ? { freshArrival: true } : {}),
    });
    if (!result) return; // Keep the old room; commitTrailArrival has already explained the impossible trail invariant.
    const built = this.enterCommittedBuilding(url, model, result, preservePlace, place, outcome);
    if (!built) return; // Failure is visible; the successful arrival remains on the trail exactly as documented.
    const suffix = message ? ` ${message}` : '';
    if (model.problem) this.hud.flash(`This site answered with an error: ${model.problem}.${suffix}`, 8000);
    else if (model.blocks.length === 0) this.hud.flash(`This page has no content without JavaScript.${suffix}`, 6000);
    else if (message) this.hud.flash(message, 6000);
    else this.hud.flash('', 0);
    this.saveSession();
  }

  /** Puts a form-result message/values onto a refreshed room's podium, when it is still there. */
  private seedFormOutcome(outcome: Extract<FormOutcome, { kind: 'refresh' }>): void {
    const controller = this.forms; if (!controller) return;
    const previous = this.building?.formsModel.blocks.find((b) => b.kind === 'form' && b.id === outcome.formId) as FormBlock | undefined;
    const form = controller.getForm(outcome.formId) ?? (previous ? [...controller.forms.values()].find((f) => f.label === previous.label) : undefined);
    if (!form?.runtime) return;
    if (outcome.values) {
      for (const [id, value] of Object.entries(outcome.values)) {
        const state = form.runtime.controls[id]; if (!state) continue;
        state.value = Array.isArray(value.value) ? [...value.value] : value.value;
        state.checked = value.checked;
      }
    }
    form.runtime.status = outcome.status;
    form.runtime.message = outcome.message;
    this.room?.repaintForms();
  }

  private formLoadFailed(building: { url: string; model: SiteModel }, err: unknown, fallback: string, outcome?: Extract<FormOutcome, { kind: 'refresh' }>): void {
    if (this.building !== building) return;
    const message = err instanceof SiteLoadError ? err.message : err instanceof Error && err.message ? err.message : fallback;
    const finalMessage = fallback.startsWith('The form finished') ? fallback : `${fallback}${message ? ` ${message}` : ''}`;
    if (outcome && this.forms) {
      const form = this.forms.getForm(outcome.formId); if (form?.runtime) { form.runtime.status = 'error'; form.runtime.message = finalMessage; this.room?.repaintForms(); }
    }
    this.hud.flash(finalMessage, 10000);
  }

  /** Blurs/commits any text the room was editing, optionally clearing its focus. */
  private blurFormEntry(clear = true): void {
    const entry = this.formEntry; if (!entry) { this.refreshHudKeyboard(); return; }
    const el = entry.area ? this.formTextarea : this.formInput;
    // Commit the text state before the element blurs; the blur listener stands down because we took entry away.
    this.forms?.setText(entry.formId, entry.controlId, el.value, el.selectionStart ?? el.value.length);
    this.formEntry = undefined;
    el.blur();
    if (clear && this.forms) this.forms.setFocus(entry.formId, undefined);
    this.refreshHudKeyboard();
  }

  /**
   * Release text editing, wherever it lives. Hidden desktop fields keep their state and lose focus;
   * headset fields drop their painted typing layer. Called before another field takes over, before a
   * non-text control, on room changes and on teardown, so no stale field keeps the HUD keyboard.
   */
  private leaveFormEditing(clear = true): void {
    this.blurFormEntry(clear);
    const forms = this.forms;
    if (forms && this.formEntry === undefined) {
      for (const form of forms.forms.values()) {
        if (!form.runtime?.keyboard) continue;
        if (clear) {
          form.runtime.focus = undefined;
          form.runtime.caret = undefined;
        }
        form.runtime.keyboard = undefined;
        form.runtime.keyboardLayer = undefined;
      }
    }
    this.refreshHudKeyboard();
  }

  /** Swings the door you went through, if you went through one. */
  private async swing(source?: Interactable): Promise<void> {
    const door = source?.door;
    if (door) await this.animate(DOOR_OPEN_MS, (t) => door.setOpen(t));
  }

  private openPage(url: string, source?: Interactable): Promise<void> {
    return this.exclusive(() => this.visitSite(url, source));
  }

  /** Loads and enters a page. Callers hold the one navigation slot; form submissions do. */
  private async visitSite(url: string, source: Interactable | undefined, loading?: Promise<SiteModel>, use?: TrailUseContext): Promise<void> {
      const door = source?.door;
      this.hud.flash('Loading…', 30_000);
      const pending = loading ?? this.sites.get(url);
      pending.catch(() => undefined);
      await this.swing(source);
      await this.faded(async () => {
        try {
          const model = await pending;
          // Enter the page the site actually delivered, not merely the link or form action asked for.
          const entered = model.url;
          const result = this.commitTrailArrival({
            mode: 'entry',
            requestedUrl: url,
            enteredUrl: entered,
            ...(model.problem ? {} : model.title ? { title: model.title } : {}),
            ...(use ? { use } : {}),
          });
          if (!result) return; // Keep the old room; commitTrailArrival has explained the trail invariant.
          const built = this.enterCommittedBuilding(entered, model, result, false, undefined, undefined);
          if (!built) return; // The arrival is real, but its room is not; fail visibly rather than half-enter.
          // Limited form behaviour runs in an isolated worker; other page scripts never reach the room.
          if (model.problem) this.hud.flash(`This site answered with an error: ${model.problem}`, 8000);
          else if (model.blocks.length === 0) this.hud.flash('This page has no content without JavaScript', 6000);
          else this.hud.flash('', 0);
        } catch (err) {
          const reason = err instanceof SiteLoadError ? err.message : 'something went wrong';
          console.warn(`Could not open ${url}:`, err);
          this.hud.flash(`Couldn't open this page: ${reason}`, 6000);
        }
        door?.setOpen(0);
      });
  }

  private pose(): Pose {
    return { x: this.rig.position.x, z: this.rig.position.z, yaw: this.yaw };
  }

  private exitLabelFor(): string {
    const previous = this.nav.previous;
    if (!previous || previous.kind === 'world') return '←';
    return `← ${previous.url.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '')}`;
  }

  private enterBuilding(url: string, model: SiteModel, roomIndex: number, arrive: 'entry' | 'far'): void {
    this.teardownBuilding();
    // With only the landscape behind you, the doorway out already goes back.
    const formsModel = applyIgnoreRules(model, this.ignoreRules.list);
    const plan = planBuilding(formsModel, this.measure, { hasBack: this.nav.previous?.kind === 'site' });
    const controller = this.createFormController(formsModel);
    this.forms = controller;
    this.formConfirmations.clear();
    this.building = { url, model, formsModel, plan, controller };
    this.showRoom(roomIndex, arrive);
  }

  /** Ends a building's form state: queued behaviour, submitting work and any text entry. */
  private teardownBuilding(): void {
    this.leaveFormEditing(false);
    this.hudOverlay.resetDevelopmentPanel();
    if (this.building?.controller) this.building.controller.dispose();
    else if (this.forms) this.forms.dispose();
    this.forms = null;
    this.formConfirmations.clear();
    this.refreshHudKeyboard();
  }

  /** Form controller for a newly entered building, with this browser's guarded request path. */
  private createFormController(model: SiteModel): FormController | null {
    if (!model.blocks.some((block) => block.kind === 'form')) return null;
    return new FormController(model, {
      repaint: () => this.refreshFormEditingViews(),
      siteRequest: (request) => this.siteRequest(request),
      executorFactory: (execution) => new FormExecutorClient(execution, model.url, this.jarTokenValue),
      confirmAction: (form, action, submitter) => this.confirmFormAction(form, action, submitter),
    });
  }

  private showRoom(index: number, arrive: 'entry' | 'far'): void {
    const building = this.building;
    if (!building) return;
    this.clearRoom();
    const plan = building.plan.rooms[Math.min(index, building.plan.rooms.length - 1)];
    const room = buildRoom(plan, {
      palette: building.plan.palette,
      style: building.model.style,
      exitLabel: this.exitLabelFor(),
      seed: new URL(building.url).origin,
      ...(building.model.logo ? { logo: building.model.logo } : {}),
    });
    this.room = room;
    this.roomPlan = plan;
    this.scene.add(room.group);
    this.world.group.visible = false;
    this.scene.background = new THREE.Color(building.plan.palette.background);
    this.interactables = room.interactables;
    this.occluders = room.occluders;
    this.hovered = null;
    // Cache the exact player-collision podium/decor records for both movement and the boom camera. Rebuilt once per room, never per frame.
    this.avatarCollisionSpace = roomCollisionSpace(plan.width, plan.length, plan.sign, room.colliders, plan.height);
    void this.dressLinkDoors(room, building.model.title);
    const z = arrive === 'entry' ? plan.length / 2 - 2 : -plan.length / 2 + 2;
    // Just off the room's centre line, so that walking straight on slides past the podium.
    this.setPose({ x: ARRIVAL_X, z, yaw: arrive === 'entry' ? 0 : Math.PI });
  }

  private clearRoom(): void {
    // A room change takes the focused field's place with it; the building (and decisions panel) stays.
    this.leaveFormEditing();
    this.refreshDevelopmentPanel();
    // setPose happens after room assignment in showRoom; until then make world space current so a boom can never use a disposed room's decor.
    this.avatarCollisionSpace = this.world ? worldCollisionSpace(this.world.colliders, this.world.dims.walkRadius) : null;
    if (this.room) {
      this.scene.remove(this.room.group);
      this.room.dispose();
    }
    this.room = null;
    this.roomPlan = null;
  }

  private showWorld(pose?: Pose): void {
    this.teardownBuilding();
    this.clearRoom();
    this.building = null;
    this.avatarCollisionSpace = worldCollisionSpace(this.world.colliders, this.world.dims.walkRadius);
    this.world.group.visible = true;
    this.scene.background = new THREE.Color(0x03040c);
    this.setWorldInteractables();
    this.hovered = null;
    this.setPose(pose ?? SPAWN);
  }

  /** Returns to a history entry. An evicted page may fail to reload; the landscape always works. */
  private async restore(target: { location: Location; pose?: Pose }): Promise<void> {
    this.lastTrailCommit = null; // Back/crumb/resume restore an entry; they are not fresh arrivals.
    if (target.location.kind === 'world') {
      this.showWorld(target.pose);
      return;
    }
    try {
      const model = await this.sites.get(target.location.url);
      this.enterBuilding(target.location.url, model, target.location.room, 'entry');
      if (target.pose) this.setPose(target.pose);
    } catch (err) {
      console.warn(`Could not return to ${target.location.url}:`, err);
      this.hud.flash("Couldn't reopen that page, so you're back outside", 6000);
      this.showWorld(this.nav.home().pose);
    }
  }

  private goBack(source?: Interactable): Promise<void> {
    if (!this.nav.previous) return Promise.resolve();
    return this.exclusive(async () => {
      await this.swing(source);
      await this.faded(async () => {
        const target = this.nav.back();
        if (target) await this.restore(target);
      });
    });
  }

  private goHome(source?: Interactable): Promise<void> {
    if (this.nav.depth === 0) return Promise.resolve();
    return this.exclusive(async () => {
      await this.swing(source);
      await this.faded(() => this.restore(this.nav.home()));
    });
  }

  private switchRoom(index: number, arrive: 'entry' | 'far', source?: Interactable): Promise<void> {
    return this.exclusive(async () => {
      await this.swing(source);
      await this.faded(async () => {
        this.nav.goToRoom(index);
        this.showRoom(index, arrive);
      });
    });
  }

  // --- Movement -------------------------------------------------------------------------

  private setPose(pose: Pose): void {
    this.rig.position.x = pose.x;
    this.rig.position.z = pose.z;
    this.yaw = pose.yaw;
    this.pitch = 0;
    this.applyOrientation();
    this.settleHeight();
  }

  /**
   * Shared avatar-specific XR entry seam used by real sessionstart and the debug flag: reset the camera child to the exact pre-avatar pose, zero pitch, hide the desktop avatar and (with a selection) flash the flat-view-only notice. The rest of real session handling (immersive HUD, splash, help, etc.) stays in bindXr.
   */
  private applyXrPresentationCamera(presenting: boolean): void {
    if (presenting) {
      this.camera.position.set(0, EYE_HEIGHT, 0);
      this.camera.rotation.set(0, 0, 0);
      this.pitch = 0;
    }
    this.syncAvatarView();
    if (presenting && this.avatarRuntime.selection) this.hud.flash(HEADSET_AVATAR_NOTICE, 8000);
  }

  /** True in a real immersive session, or in the test/debug seam that simulates one just for avatar presentation. */
  private avatarPresenting(): boolean {
    return this.renderer.xr.isPresenting || this.avatarXrDebug;
  }

  /** Builds the exact input for the pure view/boom decision from current rig, room/world and presentation state. */
  private avatarCameraInput(): Parameters<typeof avatarCamera>[0] {
    const presenting = this.avatarPresenting();
    const worldVisible = this.world.group.visible;
    const room = !worldVisible && this.roomPlan ? this.roomPlan : null;
    return {
      selection: this.avatarRuntime?.selection ?? null, // undefined only while the constructor is still building the world, before runtime exists; then first person, harmlessly superseded immediately after creation.
      xr: presenting,
      yaw: this.yaw,
      pitch: this.pitch,
      rigOrigin: { x: this.rig.position.x, y: this.rig.position.y, z: this.rig.position.z },
      space: this.avatarCollisionSpace ?? undefined,
      // Terrain varies only outdoors; rooms are flat at y=0. heightAt can be expensive-ish, so it is called only for an actual third-person camera target inside avatarCamera.
      ...(worldVisible && !room ? { heightAt: (x: number, z: number) => this.world.heightAt(x, z) } : {}),
      ...(room?.height !== undefined ? { ceilingHeight: room.height } : {}),
      constants: { ...APP_AVATAR_CAMERA_CONSTANTS, ...this.avatarViewOffset },
    };
  }

  /**
   * The one camera-child writer. First person (no selection) and XR fallback write exactly what the app already did:
   * ordinary (0, 1.6, 0) and pitch outside a headset; in XR the camera is left to the headset and the avatar only hidden.
   * Otherwise this assigns the boom camera computed from the same constants as avatarView, plus real collision/terrain state.
   * It also applies avatar visibility for this exact view: shown only in desktop third person, hidden in XR or cramped first-person fallback, selection unchanged.
   */
  private syncAvatarView(): AvatarCameraOutput | null {
    if (!this.avatarRuntime) return null; // constructor order: first pose happens before the runtime is created only if future code moves it; that first pose is overwritten as soon as runtime exists.
    const output = avatarCamera(this.avatarCameraInput());
    this.lastAvatarCamera = output;
    const group = this.avatarRuntime.avatarGroup;
    if (group) group.visible = output.avatarVisible;
    if (!output.view) return output; // XR: existing headset camera path remains authoritative, exactly as before avatars.
    this.camera.position.set(output.view.localPosition.x, output.view.localPosition.y, output.view.localPosition.z);
    this.camera.rotation.set(output.view.localRotation.x, output.view.localRotation.y, output.view.localRotation.z, 'XYZ');
    this.camera.updateMatrixWorld(true);
    return output;
  }

  /** Solves yaw/stored pitch so the actual boom camera (or ordinary first-person eye) aims at a world target. Shared by debug and form aiming. */
  private solveAvatarAim(target: THREE.Vector3): { yaw: number; pitch: number } {
    const base = this.avatarCameraInput();
    return aimAvatarCamera({
      selection: this.avatarRuntime?.selection ?? null,
      xr: this.avatarPresenting(),
      rigOrigin: { x: this.rig.position.x, y: this.rig.position.y, z: this.rig.position.z },
      target: { x: target.x, y: target.y, z: target.z },
      ...(base.space ? { space: base.space } : {}),
      ...(base.heightAt ? { heightAt: base.heightAt } : {}),
      ...(base.ceilingHeight !== undefined ? { ceilingHeight: base.ceilingHeight } : {}),
      ...(base.constants ? { constants: base.constants } : {}),
      initialYaw: this.yaw,
      initialPitch: this.pitch,
    });
  }

  private applyOrientation(): void {
    this.rig.rotation.y = this.yaw;
    // This is intentionally the only place non-XR camera orientation is written on control changes. frame() also calls it after movement/tweens/physics, so boom is never a stored offset.
    if (!this.avatarRuntime) {
      if (!this.renderer.xr.isPresenting) this.camera.rotation.x = this.pitch; // constructor before runtime only
      return;
    }
    this.syncAvatarView();
  }

  private settleHeight(): void {
    const { x, z } = this.rig.position;
    this.rig.position.y = this.world.group.visible ? this.world.heightAt(x, z) : 0;
    // Vertical rig movement affects both boom camera height and terrain clearance.
    if (this.avatarRuntime) this.syncAvatarView();
  }

  private moveBy(dx: number, dz: number): void {
    let next = { x: this.rig.position.x + dx, z: this.rig.position.z + dz };
    const space = this.avatarCollisionSpace;
    // Identical rules to the former inline code, now shared by the third-person boom. While a room exists its podium/decor and rect always win, even if the landscape is also loaded behind it.
    if (space) next = constrainPlayerPosition(next, space);
    this.rig.position.x = next.x;
    this.rig.position.z = next.z;
    this.settleHeight();
    // Boom depends on the new position and terrain under it; keep it derived, not a saved offset.
    this.applyOrientation();
  }

  private updateMotion(dt: number): void {
    const motion = readMotion(this.keys.held, this.heldButtons);
    this.avatarRuntime.tickWalking(dt, !!(motion.forward || motion.strafe));
    const presenting = this.renderer.xr.isPresenting;
    if (motion.yaw) {
      const turn = motion.yaw * config().movement.lookSpeed * dt;
      if (presenting) this.turnAroundHead(turn);
      else this.yaw += turn;
    }
    if (motion.pitch && !presenting) {
      this.pitch = Math.max(-PITCH_LIMIT, Math.min(PITCH_LIMIT, this.pitch + motion.pitch * config().movement.lookSpeed * dt));
    }
    if (motion.yaw || motion.pitch) this.applyOrientation();
    if (!motion.forward && !motion.strafe) return;
    const { walkSpeed } = config().movement;
    const speed = walkSpeed * this.speed * dt;
    const norm = Math.hypot(motion.forward, motion.strafe);
    const heading = presenting ? this.headYaw() : this.yaw;
    const sin = Math.sin(heading);
    const cos = Math.cos(heading);
    const f = (motion.forward / norm) * speed;
    const s = (motion.strafe / norm) * speed;
    const steps = Math.max(1, Math.ceil(speed / MAX_MOVE_STEP));
    for (let i = 0; i < steps; i++) this.moveBy((-sin * f + cos * s) / steps, (-cos * f - sin * s) / steps);
  }

  /** Runs a HUD button's action. Held buttons act through updateMotion while they're down. */
  /** Names the page after the app, and shows or hides its name and the help line as the settings say. */
  private applyPageSettings(): void {
    const { app, hud } = config();
    document.title = app.name;
    const brand = document.getElementById('brand');
    if (brand) {
      brand.hidden = !hud.brand;
      const name = brand.querySelector('span');
      if (name) name.textContent = app.name;
      brand.querySelector('img')?.setAttribute('src', app.logo);
    }
    const help = document.getElementById('help');
    // The settings can leave it out for everyone; each person can then leave it out for themselves.
    if (help) help.hidden = !hud.help || !this.helpWanted();
  }

  /** Centres the app's name and logo above the HUD control column. */
  private placeBrand(): void {
    const brand = document.getElementById('brand');
    if (!brand) return;
    const { halfW, halfH } = viewExtents(this.camera.aspect, this.camera.fov);
    const { compass } = this.hud.layout;
    const centreX = ((halfW + compass.x) / (halfW * 2)) * window.innerWidth;
    const compassTop = ((halfH - (compass.y + compass.radius)) / (halfH * 2)) * window.innerHeight;
    brand.style.left = `${Math.round(centreX)}px`;
    brand.style.right = 'auto';
    brand.style.transform = 'translateX(-50%)';
    brand.style.top = `${Math.max(4, Math.round(compassTop - brand.offsetHeight - BRAND_GAP_PX))}px`;
  }

  private restoreSpeed(): void {
    try {
      const saved = Number(this.storage?.getItem(SPEED_KEY));
      // Going through the slider's own scale keeps out-of-range values out.
      if (saved > 0) this.setSpeed(speedAt(sliderPosition(saved)));
    } catch {
      // Normal speed will do.
    }
  }

  private setSpeed(speed: number): void {
    if (speed === this.speed) return;
    this.speed = speed;
    this.hud.setSpeed(speed);
    try {
      this.storage?.setItem(SPEED_KEY, String(speed));
    } catch {
      // It just won't be remembered.
    }
  }

  private setHudOpacity(value: number): void {
    this.hudTransparencyValue = Math.max(25, Math.min(100, Math.round(Number.isFinite(value) ? value : 100)));
    this.hud.setTransparency(this.hudTransparencyValue);
    this.hudOverlay.setHudOpacity(this.hudTransparencyValue);
    const help = document.getElementById('help');
    if (help) help.style.opacity = String(this.hudTransparencyValue / 100);
    try { this.storage?.setItem(HUD_OPACITY_KEY, String(this.hudTransparencyValue)); } catch { /* The live setting still applies for this visit. */ }
  }

  /** Moves the speed slider to where a ray points, as during a drag. */
  private dragSliderWith(ray: THREE.Ray): void {
    const fraction = this.hud.sliderFractionFrom(ray);
    if (fraction !== null) this.setSpeed(speedAt(fraction));
  }

  private dragTransparencySliderWith(ray: THREE.Ray): void {
    const fraction = this.hud.sliderFractionFrom(ray, true);
    if (fraction !== null) this.setHudOpacity(25 + fraction * 75);
  }

  /**
   * Development mode's two HUD buttons. These are not a Settings page: the ray/mouse hits real HUD controls.
   * The panel is a DOM overlay, so desktop gets it directly and WebXR only when the session granted one.
   */
  private toggleDevelopmentPanel(kind: DevelopmentPanelKind): boolean {
    if (!this.developmentEnabledValue || !isDevelopmentHudButton(kind)) return false;
    if (!domOverlayUsable(this.renderer.xr.isPresenting, this.domOverlayState)) {
      // Do not pretend a panel is visible in the headset; the painted scene cannot show DOM.
      this.hud.flash('Development panels need a WebXR DOM overlay, which this session does not support. Use a desktop browser, or a headset browser with DOM overlay.', 7000);
      return false;
    }
    // A development button is a non-text action; leave any field before opening over it.
    this.leaveFormEditing(true);
    this.releaseEverything();
    if (this.pointerLocked()) document.exitPointerLock();
    const next = this.hudOverlay.toggleDevelopmentPanel(kind);
    if (next === 'originalPage') {
      this.hudOverlay.setOriginalPage(originalPageView(this.developmentBuilding()));
      this.hudOverlay.refreshFrameFit();
      this.hud.flash('Original page shown in the development panel', 2500);
    } else if (next === 'decisions') {
      this.refreshDevelopmentPanel();
      this.hud.flash('Rendering decisions shown in the development panel', 2500);
    } else {
      this.hud.flash('Development panel closed', 1800);
    }
    return false;
  }

  private pressHudButton(id: HudControlId): boolean {
    if (!this.hud.isEnabled(id)) return false;
    if (isDevelopmentHudButton(id)) return this.toggleDevelopmentPanel(id);
    const def = HUD_BUTTONS.find((button) => button.id === id);
    if (def?.hold) {
      this.heldButtons.add(id);
      this.hud.setPressed(id, true);
      return true;
    }
    if (id === 'back') void this.goBack();
    else if (id === 'open') this.activate();
    else if (id === 'bookmarks') this.openPanel();
    else if (id === 'places') this.openPlaces();
    else if (id === 'guide') this.openGuide();
    else if (id === 'settings') this.openSettings();
    else if (id === 'hide' || id === 'restore') this.setHudHidden(id === 'hide');
    return false;
  }

  private releaseHudButton(id: HudControlId): void {
    this.heldButtons.delete(id);
    this.hud.setPressed(id, false);
  }

  /** Lets go of everything, for whenever a release might not be reported to us. */
  private releaseEverything(): void {
    this.keys.clear();
    this.dragging = false;
    this.draggingSlider = false;
    this.draggingTransparencySlider = false;
    this.releaseAllHudButtons();
  }

  private releaseAllHudButtons(): void {
    for (const id of [...this.heldButtons]) this.releaseHudButton(id);
    this.mouseHeld.clear();
    this.controllerHeld.clear();
  }

  private pointerLocked(): boolean {
    return document.pointerLockElement === this.renderer.domElement;
  }

  private setPointerFrom(event: MouseEvent): void {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointer ??= new THREE.Vector2();
    this.pointer.set(((event.clientX - rect.left) / rect.width) * 2 - 1, -((event.clientY - rect.top) / rect.height) * 2 + 1);
  }

  private hudButtonAtPointer(): HudControlId | null {
    if (!this.pointer || this.pointerLocked()) return null;
    this.raycaster.setFromCamera(this.pointer, this.camera);
    this.raycaster.far = HUD_REACH;
    return this.hud.buttonAt(this.raycaster);
  }

  /** The full action behind a HUD control, standard or development. */
  private hudButtonLabel(id: HudControlId): string | undefined {
    return HUD_BUTTONS.find((b) => b.id === id)?.label ?? DEVELOPMENT_HUD_BUTTONS.find((b) => b.id === id)?.label;
  }

  /** Whether the mouse is on the slider. Leaves the raycaster aimed along the mouse. */
  private onSliderAtPointer(): boolean {
    if (!this.pointer || this.pointerLocked()) return false;
    this.raycaster.setFromCamera(this.pointer, this.camera);
    this.raycaster.far = HUD_REACH;
    return this.hud.isOnSlider(this.raycaster);
  }

  private onTransparencySliderAtPointer(): boolean {
    if (!this.pointer || this.pointerLocked()) return false;
    this.raycaster.setFromCamera(this.pointer, this.camera);
    this.raycaster.far = HUD_REACH;
    return this.hud.isOnTransparencySlider(this.raycaster);
  }

  private togglePointerLock(): void {
    const canvas = this.renderer.domElement;
    if (this.pointerLocked()) document.exitPointerLock();
    else void Promise.resolve(canvas.requestPointerLock?.()).catch(() => undefined);
  }

  private bindDesktopInput(): void {
    const canvas = this.renderer.domElement;
    window.addEventListener('resize', () => {
      this.camera.aspect = window.innerWidth / window.innerHeight;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(window.innerWidth, window.innerHeight);
      if (!this.renderer.xr.isPresenting) this.hud.setViewport(this.camera.aspect, this.camera.fov, window.innerHeight);
      this.hudOverlay.refreshFrameFit();
      this.placeBrand();
      // Projection/viewport change never changes the selection, but the camera matrices/rays must reflect the new aspect immediately.
      this.syncAvatarView();
    });
    window.addEventListener('keydown', (event) => {
      // Nothing behind the welcome moves while it's up.
      if (this.splash.isOpen) {
        if (event.key === 'Escape') this.splash.close();
        return;
      }
      // While a panel or the search box is open, the keyboard is for typing.
      const overlay = this.openOverlay;
      if (overlay) {
        if (event.code === 'Escape') overlay.close();
        return;
      }
      if (this.typingSearch || this.typingForm) return;
      if (event.key === '?' && !this.renderer.xr.isPresenting) {
        this.openGuide();
        return;
      }
      // Browser shortcuts such as Cmd+N are not for us, and repeats of a released key are ignored.
      if (!this.keys.down(event)) return;
      if (event.code.startsWith('Arrow') || event.code === 'Space' || MOVEMENT_KEYS.has(event.code)) event.preventDefault();
      // The keys are doing the aiming now. Done here since a quick tap can fall between frames.
      if (MOVEMENT_KEYS.has(event.code)) this.pointer = null;
      if (event.repeat) return;
      if (OPEN_KEYS.has(event.code)) this.openWithKey();
      if (event.code === 'Backspace') {
        event.preventDefault();
        void this.goBack();
      }
      // Shortcuts stay distinct from WASD movement: Places, Bookmarks, Mouse look and HUD visibility.
      if (event.code === 'KeyU') this.setHudHidden(!this.hud.collapsed);
      if (event.code === 'KeyM') this.togglePointerLock();
      if (event.code === 'KeyP' || event.code === 'KeyB') {
        // Without this, the letter would land in the field that's about to get focus.
        event.preventDefault();
        if (event.code === 'KeyP') this.openPlaces();
        else this.openPanel();
      }
    });
    window.addEventListener('keyup', (event) => this.keys.up(event));
    // None of these leave us any chance of hearing about a key or button coming up.
    window.addEventListener('blur', () => this.releaseEverything());
    window.addEventListener('pagehide', () => this.releaseEverything());
    window.addEventListener('contextmenu', () => this.releaseEverything());
    document.addEventListener('visibilitychange', () => {
      if (document.hidden) this.releaseEverything();
    });

    canvas.addEventListener('mousedown', (event) => {
      // Only the main button. A right-click is for the context menu, and on Windows its menu only
      // comes up after the button is released, which would otherwise have opened a door first.
      if (event.button !== 0) return;
      if (this.pointerLocked()) {
        this.activate();
        return;
      }
      this.setPointerFrom(event);
      // The press that dismisses a panel does nothing else.
      if (this.openOverlay) {
        event.preventDefault();
        return;
      }
      const crumb = this.crumbAtPointer();
      if (crumb?.index !== undefined && crumb.index !== null) {
        event.preventDefault();
        void this.goToCrumb(crumb.index);
        return;
      }
      if (this.pointer && this.onSliderAtPointer()) {
        event.preventDefault();
        this.draggingSlider = true;
        this.dragSliderWith(this.raycaster.ray);
        return;
      }
      if (this.pointer && this.onTransparencySliderAtPointer()) {
        event.preventDefault();
        this.draggingTransparencySlider = true;
        this.dragTransparencySliderWith(this.raycaster.ray);
        return;
      }
      const button = this.hudButtonAtPointer();
      if (button) {
        // Otherwise the press would take focus straight back from a panel this button opens.
        event.preventDefault();
        if (this.pressHudButton(button)) this.mouseHeld.add(button);
        return;
      }
      this.dragging = true;
      this.dragDistance = 0;
    });
    window.addEventListener('mouseup', () => {
      this.draggingSlider = false;
      this.draggingTransparencySlider = false;
      for (const id of this.mouseHeld) this.releaseHudButton(id);
      this.mouseHeld.clear();
      if (this.dragging && this.dragDistance < DRAG_THRESHOLD_PX) this.activateAimed();
      this.dragging = false;
    });
    window.addEventListener('mousemove', (event) => {
      this.keys.syncShift(event.shiftKey);
      const locked = this.pointerLocked();
      // The button came up somewhere we couldn't see it, such as outside the window.
      if (!locked && event.buttons === 0) {
        this.dragging = false;
        this.draggingSlider = false;
        this.draggingTransparencySlider = false;
        for (const id of this.mouseHeld) this.releaseHudButton(id);
        this.mouseHeld.clear();
      }
      if (this.draggingSlider) {
        this.setPointerFrom(event);
        if (this.pointer) {
          this.raycaster.setFromCamera(this.pointer, this.camera);
          this.dragSliderWith(this.raycaster.ray);
        }
        return;
      }
      if (this.draggingTransparencySlider) {
        this.setPointerFrom(event);
        if (this.pointer) {
          this.raycaster.setFromCamera(this.pointer, this.camera);
          this.dragTransparencySliderWith(this.raycaster.ray);
        }
        return;
      }
      if (!locked) {
        if (event.target === canvas) this.setPointerFrom(event);
        else if (!this.dragging) this.pointer = null;
      }
      if (!locked && !this.dragging) return;
      this.dragDistance += Math.abs(event.movementX) + Math.abs(event.movementY);
      // Dragging pulls the view round, as if taking hold of the scene: right turns you left. Captured mouse look turns the way the mouse goes.
      this.yaw += (locked ? -1 : 1) * event.movementX * 0.0022;
      this.pitch = Math.max(-PITCH_LIMIT, Math.min(PITCH_LIMIT, this.pitch - event.movementY * 0.0022));
      this.applyOrientation();
    });
  }

  // --- VR -------------------------------------------------------------------------------

  private bindXr(): void {
    // DOM Overlay is optional: VR must still open on headsets without it. It only carries the
    // HUD keyboard and, in development mode, the two panels; the painted podium keys remain the fallback.
    const xr = navigator.xr;
    if (xr) {
      void xr.isSessionSupported('immersive-vr').then((supported) => {
        if (supported) document.body.appendChild(VRButton.createButton(this.renderer, vrSessionInit(this.hudOverlay.root)));
      }).catch((error: unknown) => {
        console.warn('Could not determine immersive WebXR support:', error);
      });
    }
    for (const i of [0, 1]) {
      const controller = this.renderer.xr.getController(i);
      this.rig.add(controller);
      const ray = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0, 0), new THREE.Vector3(0, 0, -POINTER_LINE_LENGTH)]),
        new THREE.LineBasicMaterial({ color: 0xbcd0ff, transparent: true, opacity: 0.6 }),
      );
      ray.name = 'pointer';
      controller.add(ray);
      controller.addEventListener('connected', (event) => this.xrSources.set(controller, (event as unknown as { data: XRInputSource }).data));
      controller.addEventListener('disconnected', () => this.xrSources.delete(controller));
      // A press on the HUD belongs to the HUD, and holds for as long as the trigger does.
      controller.addEventListener('selectstart', () => {
        this.aimRayFromController(controller);
        const crumb = this.hud.crumbAt(this.raycaster);
        if (crumb?.index !== undefined && crumb.index !== null) {
          this.controllerOnHud.add(controller);
          void this.goToCrumb(crumb.index);
          return;
        }
        if (this.hud.isOnSlider(this.raycaster)) {
          this.controllerOnSlider.add(controller);
          this.controllerOnHud.add(controller);
          return;
        }
        if (this.hud.isOnTransparencySlider(this.raycaster)) {
          this.controllerOnTransparencySlider.add(controller);
          this.controllerOnHud.add(controller);
          return;
        }
        const button = this.hud.buttonAt(this.raycaster);
        if (button && this.pressHudButton(button)) this.controllerHeld.set(controller, button);
        if (button) this.controllerOnHud.add(controller);
      });
      controller.addEventListener('selectend', () => {
        this.controllerOnSlider.delete(controller);
        this.controllerOnTransparencySlider.delete(controller);
        const held = this.controllerHeld.get(controller);
        if (held) this.releaseHudButton(held);
        this.controllerHeld.delete(controller);
      });
      controller.addEventListener('select', () => {
        if (!this.controllerOnHud.delete(controller)) this.activateFrom(controller);
      });
      this.xrControllers.push(controller);
    }
    this.renderer.xr.addEventListener('sessionstart', () => {
      const session = this.renderer.xr.getSession();
      this.domOverlayState = session?.domOverlayState?.type ?? null;
      if (!this.domOverlayState) {
        // Painted keys still work, but DOM panels/keyboard cannot appear. Say so once, not every frame.
        this.hud.flash(this.developmentEnabledValue
          ? 'This headset session has no DOM overlay: podium typing keys work, but the development panels cannot be shown.'
          : 'This headset session has no DOM overlay: use the podium typing keys.', 6000);
      }
      // It's on the page, which can't be seen from inside the headset.
      this.splash.close();
      this.hud.setImmersive();
      this.hud.reticle.visible = false;
      // XR keeps first-person headset semantics: the shared avatar-XR seam resets the camera child and hides the model, while selection persists.
      this.applyXrPresentationCamera(true);
      document.getElementById('help')?.setAttribute('hidden', '');
    });
    this.renderer.xr.addEventListener('sessionend', () => {
      this.domOverlayState = null;
      // No hidden desktop field exists for a headset-edited control; end that editing rather than leave a dead HUD keyboard.
      this.leaveFormEditing(true);
      this.releaseAllHudButtons();
      // A trigger held as the session ended never reports its release, and would otherwise swallow
      // the next press in another session, or keep dragging the slider.
      this.controllerOnSlider.clear();
      this.controllerOnTransparencySlider.clear();
      this.controllerOnHud.clear();
      this.camera.position.set(0, EYE_HEIGHT, 0);
      this.camera.rotation.set(0, 0, 0);
      this.camera.fov = 70;
      this.camera.updateProjectionMatrix();
      this.hud.setViewport(this.camera.aspect, this.camera.fov, window.innerHeight);
      // Back to flat/desktop: re-derive boom from the current rig/room/world and show the selected avatar again (if not in cramped fallback), rather than leaving the headset pose pinned.
      this.syncAvatarView();
      document.getElementById('help')?.removeAttribute('hidden');
    });
  }

  private updateXr(dt: number): void {
    for (const controller of this.controllerOnSlider) {
      this.aimRayFromController(controller);
      this.dragSliderWith(this.raycaster.ray);
    }
    for (const controller of this.controllerOnTransparencySlider) {
      this.aimRayFromController(controller);
      this.dragTransparencySliderWith(this.raycaster.ray);
    }
    for (const source of this.xrSources.values()) {
      const pad = source.gamepad;
      if (!pad) continue;
      const stick = thumbstick(pad.axes);
      if (source.handedness === 'left') {
        // The direction of movement follows the head, not the rig.
        const { dx, dz } = stickToMovement(stick.x, stick.y, this.headYaw(), config().movement.walkSpeed * this.speed, dt);
        if (dx || dz) this.moveBy(dx, dz);
      } else if (source.handedness === 'right') {
        const turn = this.snapTurn.update(stick.x);
        if (turn) this.turnAroundHead(turn);
        // B on the right controller goes back.
        if (this.xrBack.update(pad.buttons[5]?.pressed ?? false)) void this.goBack();
      }
    }
  }

  private headDirection(): THREE.Vector3 {
    const direction = new THREE.Vector3();
    const camera = this.renderer.xr.isPresenting ? this.renderer.xr.getCamera() : this.camera;
    return camera.getWorldDirection(direction);
  }

  private headYaw(): number {
    const head = this.headDirection();
    return Math.atan2(-head.x, -head.z);
  }

  /** Rotates the rig about the player's head, so that a snap turn doesn't also shift them. */
  private turnAroundHead(angle: number): void {
    const head = new THREE.Vector3();
    this.renderer.xr.getCamera().getWorldPosition(head);
    const dx = this.rig.position.x - head.x;
    const dz = this.rig.position.z - head.z;
    const cos = Math.cos(angle);
    const sin = Math.sin(angle);
    this.rig.position.x = head.x + dx * cos + dz * sin;
    this.rig.position.z = head.z - dx * sin + dz * cos;
    this.yaw += angle;
    this.applyOrientation();
  }

  // --- Pointing -------------------------------------------------------------------------

  private castFrom(origin: THREE.Vector3, direction: THREE.Vector3): RayHit | null {
    this.raycaster.set(origin, direction);
    // Anything you can see, you can open, however far away. So what's hidden has to stay out of it.
    this.raycaster.far = Infinity;
    const meshes = [...this.interactables.map((i) => i.mesh), ...this.occluders];
    const hits = this.raycaster.intersectObjects(meshes, false);
    for (const hit of hits) {
      const interactable = this.interactables.find((i) => i.mesh === hit.object);
      if (!interactable && this.occluders.includes(hit.object)) return null;
      const resolved = interactable?.resolve(hit.uv ?? null);
      if (interactable && resolved) return { interactable, resolved };
    }
    return null;
  }

  private castFromCamera(): RayHit | null {
    const origin = new THREE.Vector3();
    const direction = new THREE.Vector3();
    this.camera.getWorldPosition(origin);
    this.camera.getWorldDirection(direction);
    return this.castFrom(origin, direction);
  }

  private aimRayFromController(controller: THREE.Group): void {
    const origin = new THREE.Vector3();
    const quaternion = new THREE.Quaternion();
    controller.getWorldPosition(origin);
    controller.getWorldQuaternion(quaternion);
    this.raycaster.set(origin, new THREE.Vector3(0, 0, -1).applyQuaternion(quaternion));
    this.raycaster.far = HUD_REACH;
  }

  private castFromController(controller: THREE.Group): RayHit | null {
    this.aimRayFromController(controller);
    return this.castFrom(this.raycaster.ray.origin.clone(), this.raycaster.ray.direction.clone());
  }

  /** Under the mouse if it's in use, otherwise under the ring. */
  private castAimed(): RayHit | null {
    if (!this.pointer || this.pointerLocked()) return this.castFromCamera();
    this.raycaster.setFromCamera(this.pointer, this.camera);
    return this.castFrom(this.raycaster.ray.origin.clone(), this.raycaster.ray.direction.clone());
  }

  private activate(): void {
    const hit = this.castFromCamera();
    if (hit) this.perform(hit);
  }

  private activateAimed(): void {
    const hit = this.castAimed();
    if (hit) this.perform(hit);
  }

  /** A key has no position of its own, so it takes whichever of mouse or ring is on something. */
  private openWithKey(): void {
    const hit = this.castAimed() ?? this.castFromCamera();
    if (hit) this.perform(hit);
  }

  private activateFrom(controller: THREE.Group): void {
    const hit = this.castFromController(controller);
    if (hit) this.perform(hit);
  }

  private updateHover(): void {
    let hit: RayHit | null = null;
    let button: HudControlId | null = null;
    let onSlider = false;
    let onTransparencySlider = false;
    let crumb: ReturnType<Hud['crumbAt']> = null;
    if (this.renderer.xr.isPresenting) {
      for (const controller of this.xrControllers) {
        this.aimRayFromController(controller);
        onSlider = this.hud.isOnSlider(this.raycaster);
        onTransparencySlider = this.hud.isOnTransparencySlider(this.raycaster);
        if (onSlider || onTransparencySlider) break;
        button = this.hud.buttonAt(this.raycaster);
        if (button) break;
        hit = this.castFromController(controller);
        if (hit) break;
      }
    } else {
      crumb = this.draggingSlider ? null : this.crumbAtPointer();
      onTransparencySlider = !crumb && (this.draggingTransparencySlider || this.onTransparencySliderAtPointer());
      onSlider = !crumb && (this.draggingSlider || this.onSliderAtPointer() || onTransparencySlider);
      button = onSlider || crumb ? null : this.hudButtonAtPointer();
      if (!button && !onSlider && !crumb) hit = this.castAimed();
      const canvas = this.renderer.domElement;
      canvas.style.cursor = this.dragging ? 'grabbing' : button || hit || onSlider || crumb ? 'pointer' : 'grab';
      // The ring only means something while it, not the mouse, is doing the aiming.
      this.hud.reticle.visible = !this.reticleHidden && (!this.pointer || this.pointerLocked());
    }
    this.hud.setHoveredButton(button);
    if (hit?.interactable !== this.hovered?.interactable) {
      this.hovered?.interactable.door?.setHighlight(false);
      hit?.interactable.door?.setHighlight(true);
    }
    this.hovered = hit;
    const buttonLabel = button ? this.hudButtonLabel(button) : undefined;
    this.hud.setStatus(crumb ? `Back to ${crumb.label}` : onTransparencySlider ? 'Transparency' : onSlider ? `Movement speed: ${this.speed}×` : (buttonLabel ?? hit?.resolved.label ?? ''));
  }

  // --- Frame loop -----------------------------------------------------------------------

  private runTweens(now: number): void {
    const finished: Tween[] = [];
    for (const tween of this.tweens) {
      if (tween.start < 0) tween.start = now;
      const t = Math.min(1, (now - tween.start) / tween.duration);
      tween.step(t);
      if (t >= 1) finished.push(tween);
    }
    if (finished.length) {
      this.tweens = this.tweens.filter((tween) => !finished.includes(tween));
      finished.forEach((tween) => tween.done());
    }
  }

  /** The trail shown on the HUD: the valley, then each page, with the room if it's past the first. */
  private crumbLabels(): string[] {
    return this.nav.history.map((entry) => {
      if (entry.location.kind === 'world') return 'Valley';
      const name = entry.title ?? new URL(entry.location.url).hostname.replace(/^www\./, '');
      return entry.location.room > 0 ? `${name} (room ${entry.location.room + 1})` : name;
    });
  }

  /** Goes back along the trail to an earlier place. */
  private goToCrumb(index: number): Promise<void> {
    return this.exclusive(() =>
      this.faded(async () => {
        const target = this.nav.goTo(index);
        if (target) await this.restore(target);
      }),
    );
  }

  private crumbAtPointer() {
    if (!this.pointer || this.pointerLocked()) return null;
    this.raycaster.setFromCamera(this.pointer, this.camera);
    this.raycaster.far = HUD_REACH;
    return this.hud.crumbAt(this.raycaster);
  }

  private updateHud(): void {
    this.hud.setCrumbs(this.building ? this.crumbLabels() : []);
    this.hud.setDevelopmentEnabled(this.developmentEnabledValue && this.building !== null);
    this.hud.setEnabled('back', this.nav.previous !== null);
    this.hud.setEnabled('guide', !this.renderer.xr.isPresenting);
    // Typing needs the page, which can't be seen in a headset.
    this.hud.setEnabled('bookmarks', !this.renderer.xr.isPresenting);
    // Somewhere to go only with a feed or a friend; in a headset, the fingerpost does it.
    this.hud.setShown('places', this.world.land.clusters.length > 1);
    this.hud.setEnabled('places', !this.renderer.xr.isPresenting);
    this.hud.setShown('settings', !!this.settingsPanel);
    this.hud.setEnabled('settings', !this.renderer.xr.isPresenting);
    const head = this.headDirection();
    this.hud.setHeading(headingFromDirection(head.x, head.z));
  }

  private frame(now: number): void {
    const dt = Math.min(0.1, (now - this.lastTime) / 1000 || 0);
    this.lastTime = now;
    if (!this.busy) {
      this.updateMotion(dt);
      if (this.renderer.xr.isPresenting) this.updateXr(dt);
    }
    this.runTweens(now);
    // One camera decision per frame, after input, physics, tweens and room/world visibility have settled, before hover rays and rendering use matrices.
    this.syncAvatarView();
    this.updateHud();
    this.updateHover();
    this.hud.update(performance.now());
    if (this.world.group.visible) this.world.tick(now / 1000, { shootingStars: this.shootingStars, skyTurns: this.skyTurns, player: this.rig.position });
    if (now - this.lastSessionSave > SESSION_SAVE_MS) {
      this.lastSessionSave = now;
      this.saveSession();
    }
    this.renderer.render(this.scene, this.camera);
  }

  /** Serializable avatar/view state for Playwright and development; live camera matrices are still read separately above. */
  private avatarOutputState(output: AvatarCameraOutput) {
    const view = output.view;
    return {
      mode: output.mode,
      avatar: output.selection,
      avatarVisible: output.avatarVisible,
      localCamera: view ? [view.localPosition.x, view.localPosition.y, view.localPosition.z] : null,
      cameraPitch: view?.localRotation.x ?? null,
      worldCamera: view ? [view.worldPosition.x, view.worldPosition.y, view.worldPosition.z] : null,
      yaw: view?.avatarYaw ?? null,
      avatarFacing: [view?.avatarFacing.x ?? null, view?.avatarFacing.y ?? null, view?.avatarFacing.z ?? null],
      desiredBoom: output.desired,
      actualBoom: output.actual,
      availableBack: output.availableBack,
      limited: output.boom?.limited ?? false,
      boomDistance: output.boom?.back ?? null,
      boomQuality: output.boom?.quality ?? null,
      hit: output.collision?.hit ? { kind: output.collision.hit.kind, index: output.collision.hit.index ?? null, t: output.collision.hit.t, distance: output.collision.hit.distance } : null,
      avatarObstructed: output.collision?.avatarObstructed ?? false,
      fallbackReason: output.fallbackReason,
      terrainLift: output.terrainLift,
    };
  }

  /** Exact debug state of the live avatar, including reusable group identity/visibility and actual measured bounds. */
  private avatarDebugState() {
    const group = this.avatarRuntime?.avatarGroup ?? null;
    const output = this.lastAvatarCamera ?? this.syncAvatarView();
    return {
      selected: this.avatarRuntime?.selection ?? null,
      stored: (() => { try { return this.storage?.getItem('vr-browser.avatar') ?? null; } catch { return null; } })(), // debug: read through AccountStorage to prove persistence lane, does not affect view
      groupUuid: group?.uuid ?? null,
      groupVisible: group?.visible ?? false,
      bounds: this.avatarRuntime?.avatarBounds ?? null,
      startupFailure: this.avatarRuntime?.startupFailure ?? null,
      collisionSpace: this.avatarCollisionSpace ? { kind: this.avatarCollisionSpace.kind, colliders: this.avatarCollisionSpace.colliders.length, walkRadius: this.avatarCollisionSpace.walkRadius ?? null, room: this.avatarCollisionSpace.room ?? null } : null,
      ...(output ? { view: this.avatarOutputState(output) } : {}),
    };
  }

  /** Disposes avatar for App teardown. The rest of App retains its existing process-lifetime ownership. */
  dispose(): void {
    this.avatarRuntime.teardown();
  }

  // --- Debug surface for end-to-end tests, enabled with ?debug --------------------------

  /** Aims the centre ray at a form control on the current room's wall, through the live page layout. */
  private aimAtFormControl(formId: string, controlId: string, optionIndex?: number): boolean {
    const plan = this.roomPlan; if (!plan) return false;
    const posters = [...plan.posters, { page: plan.sign.page, x: plan.sign.x, y: plan.sign.y, z: plan.sign.z, rotationY: plan.sign.rotationY }];
    for (const poster of posters) {
      const spots = poster.page.formHotspots ?? [];
      const spot = spots.find((s) => s.formId === formId && s.controlId === controlId && (optionIndex === undefined || s.optionIndex === optionIndex));
      if (!spot) continue;
      return this.aimAtPagePoint(plan, poster, spot.x + spot.width / 2, spot.y + spot.height / 2);
    }
    return false;
  }

  /** Aims the ray at a pixel on a poster or podium in the current room. */
  private aimAtPagePoint(plan: RoomPlan, poster: { page: PosterPage; x: number; y: number; z: number; rotationY: number }, px: number, py: number): boolean {
    const u = px / poster.page.pxWidth;
    const v = 1 - py / poster.page.pxHeight;
    // A podium face is on a lectern tilted back toward the reader; posters are vertical. Aim at the
    // actual face, or a tall form can put a control metres away from where the test ray thinks it is.
    const podium = poster.page === plan.sign.page;
    const tilt = podium ? new THREE.Euler(-0.75, 0, 0) : new THREE.Euler();
    const round = new THREE.Euler(0, poster.rotationY, 0);
    const local = new THREE.Vector3((u - 0.5) * poster.page.widthM, (v - 0.5) * poster.page.heightM, podium ? 0 : 0.05).applyEuler(tilt);
    const face = podium ? new THREE.Vector3(0, poster.y, 0.04).applyEuler(round).add(new THREE.Vector3(poster.x, 0, poster.z)) : new THREE.Vector3(poster.x, poster.y, poster.z);
    const target = local.clone().applyEuler(round).add(face);
    const normal = new THREE.Vector3(0, 0, 1).applyEuler(tilt).applyEuler(round);
    const distance = Math.min(2.6, Math.max(1.6, poster.page.widthM * 1.15));
    const stand = face.clone().addScaledVector(normal, distance);
    this.rig.position.x = Math.max(-plan.width / 2 + 0.45, Math.min(plan.width / 2 - 0.45, stand.x));
    this.rig.position.z = Math.max(-plan.length / 2 + 0.45, Math.min(plan.length / 2 - 0.45, stand.z));
    this.settleHeight();
    const solved = this.solveAvatarAim(target); // against the actual boom/fallback camera, not the rig's eye alone
    this.yaw = solved.yaw;
    this.pitch = solved.pitch;
    this.pointer = null;
    this.applyOrientation();
    return true;
  }

  /** Aims the centre ray at a key on an armed form podium's typing layer. */
  private aimAtFormKey(formId: string, key: string): boolean {
    const plan = this.roomPlan; const form = this.forms?.getForm(formId); const control = plan && form?.runtime?.focus ? form.controls.find((c) => c.id === form.runtime?.focus) : undefined;
    if (!plan || !form?.runtime?.keyboard || !control) return false;
    const posters = [...plan.posters, { page: plan.sign.page, x: plan.sign.x, y: plan.sign.y, z: plan.sign.z, rotationY: plan.sign.rotationY }];
    for (const poster of posters) {
      if (!poster.page.forms?.some((f) => f.id === formId)) continue;
      const hit = formKeyboardKeys(poster.page, form.runtime.keyboardLayer ?? 'letters', control.tag === 'textarea').find((rect) => rect.key === key);
      if (!hit) return false;
      return this.aimAtPagePoint(plan, poster, hit.x + hit.width / 2, hit.y + hit.height / 2);
    }
    return false;
  }

  debugApi() {
    this.shootingStars = false;
    this.skyTurns = false;
    return {
      /** Lets the stars and moon move, as they do outside tests. */
      setSkyTurning: (on: boolean) => {
        this.skyTurns = on;
      },
      /** Moves the village to another environment, as a picker would. */
      setEnvironment: (name: string) => this.setEnvironment(name),
      setLayout: (name: string) => this.setLayout(name),
      setTreeDensity: (level: number) => this.setTreeDensity(level),
      /** What's drawn at a point on the canvas, in CSS pixels from its top left: each hit's name and its parents', nearest first. */
      /** Test/debug seam: every ray intersection from the actual camera; optional limit accommodates avatar-proof scenes, defaults to the historical five. */
      objectsAt: (px: number, py: number, limit = 5) => {
        const rect = this.renderer.domElement.getBoundingClientRect();
        const ray = new THREE.Raycaster();
        ray.setFromCamera(new THREE.Vector2((px / rect.width) * 2 - 1, -(py / rect.height) * 2 + 1), this.camera);
        const cap = Math.max(0, Math.min(100, Math.floor(limit)));
        return ray.intersectObjects(this.scene.children, true).slice(0, cap).map((hit) => {
          const names: string[] = [];
          for (let o: THREE.Object3D | null = hit.object; o; o = o.parent) names.push(o.name || o.type);
          return { distance: hit.distance, point: hit.point.toArray(), path: names.join(' < ') };
        });
      },
      /** Fades across to another village, by its key, as an arm of the fingerpost does. */
      jumpTo: (key: string) => this.jumpTo(key),
      /** Sends a shooting star across the sky now. */
      fireShootingStar: () => this.world.shootingStar.fire(this.lastTime / 1000),
      state: () => ({
        location: this.nav.current,
        depth: this.nav.depth,
        // Trail/debug state only with ?debug. Entries are clones; form stamps are structural hashes, never values/tokens.
        history: this.nav.history,
        historyIndex: this.nav.depth,
        historyRevision: this.nav.revision,
        lastTrailCommit: this.lastTrailCommit && { ...this.lastTrailCommit, ...(this.lastTrailCommit.form ? { form: { ...this.lastTrailCommit.form } } : {}) },
        busy: this.busy,
        message: this.hud.currentMessage,
        previewsDone: this.previewsDone,
        panelOpen: this.panel.isOpen,
        placesOpen: this.placesPanel.isOpen,
        layout: this.layoutName,
        treeDensity: this.treeDensityValue,
        settingsOpen: this.settingsPanel?.isOpen ?? false,
        splashOpen: this.splash.isOpen,
        occluders: this.occluders.length,
        speed: this.speed,
        sky: {
          shootingStar: { active: this.world.shootingStar.active, count: this.world.shootingStar.count, y: this.world.shootingStar.mesh.position.y },
          moon: this.world.group.getObjectByName('moon')?.getWorldPosition(new THREE.Vector3()).toArray(),
        },
        places: this.world.land.clusters.map((c) => ({ key: c.key, kind: c.kind, title: c.title, cabins: c.village.huts.length, centre: c.centre })),
        signs: this.world.signs.map((sign) => ({ cluster: sign.cluster, label: sign.label })),
        cabinStyles: this.world.huts.map((hut) => hut.group.userData.cabinStyle),
        trees: this.world.trees,
        wildlife: this.world.wildlife.map((c) => ({ style: c.style, x: c.x, y: c.y, z: c.z, mode: c.mode, airborne: c.airborne })),
        environment: this.environmentName,
        crumbs: this.hud.crumbLabels,
        heldKeys: [...this.keys.held],
        forms: this.forms ? [...this.forms.forms.values()].map((form) => ({
          id: form.id, label: form.label, action: form.action, method: form.method,
          controls: form.controls.map((c) => {
            const state = form.runtime?.controls[c.id];
            return { id: c.id, tag: c.tag, type: c.type, name: c.name, label: c.label, buttonType: c.buttonType, required: c.required, readOnly: c.readOnly, value: c.type === 'hidden' ? undefined : state?.value ?? c.value, checked: state?.checked ?? c.checked, disabled: state?.disabled ?? c.disabled, visible: c.visible, options: c.options?.map((o) => ({ value: o.value, label: o.label, selected: Array.isArray(state?.value) ? state.value.includes(o.value) : o.selected, disabled: o.disabled })) };
          }),
          runtime: form.runtime ? { focus: form.runtime.focus, caret: form.runtime.caret, keyboard: form.runtime.keyboard, keyboardLayer: form.runtime.keyboardLayer, errors: { ...form.runtime.errors }, status: form.runtime.status, message: form.runtime.message } : undefined,
        })) : [],
        search: {
          typing: this.typingSearch,
          text: this.searchInput.value,
          cabin: this.searchCabinState && {
            title: this.searchCabinState.style.title,
            url: this.searchCabinState.url,
            ...this.world.existingSearchCabin()?.placement,
          },
        },
        worldVisible: this.world.group.visible,
        pose: this.pose(),
        eye: this.camera.getWorldPosition(new THREE.Vector3()).toArray(),
        avatar: this.avatarDebugState(),
        hovered: this.hovered?.resolved.label ?? null,
        pitch: this.pitch,
        compass: { heading: this.hud.heading, label: this.hud.headingLabel, cardRotation: this.hud.cardRotation },
        hud: {
          ...Object.fromEntries(HUD_BUTTONS.map((b) => [b.id, this.hud.isEnabled(b.id)])),
          ...(this.developmentEnabledValue ? Object.fromEntries(DEVELOPMENT_HUD_BUTTONS.map((b) => [b.id, this.hud.isEnabled(b.id)])) : {}),
        },
        hudHidden: this.hud.collapsed,
        hudShown: {
          ...Object.fromEntries(HUD_BUTTONS.map((b) => [b.id, this.hud.isShown(b.id)])),
          ...(this.developmentEnabledValue ? Object.fromEntries(DEVELOPMENT_HUD_BUTTONS.map((b) => [b.id, this.hud.isShown(b.id)])) : {}),
        },
        hudKeyboard: (() => {
          const field = this.hudKeyboardField();
          const model = field ? hudKeyboardModel(field.form.label, field.control, field.state, field.caret, field.layer) : null;
          return {
            visible: this.hudOverlay.keyboardVisible,
            formId: field?.form.id ?? null,
            controlId: field?.control.id ?? null,
            value: model?.value ?? null,
            caret: model?.caret ?? null,
            layer: model?.layer ?? null,
            fieldLabel: model?.fieldLabel ?? null,
            hint: model?.hint ?? null,
            keys: model ? [...model.characters.flat().map((k) => k.action), ...model.controls.map((k) => k.action)] : [],
          };
        })(),
        development: {
          enabled: this.developmentEnabledValue,
          panel: this.hudOverlay.developmentPanel,
          transparency: this.hudOverlay.transparency,
          domOverlay: this.domOverlayState,
          focusedElement: document.activeElement?.id ?? null,
        },
        cursor: this.renderer.domElement.style.cursor,
        huts: this.world.huts.map((hut, i) => ({
          title: this.hutTitles[i],
          x: hut.placement.x,
          z: hut.placement.z,
          doorstep: hut.placement.doorstep,
          rotationY: hut.placement.rotationY,
          hidden: this.world.hiddenHuts.has(i),
        })),
        pathCount: this.world.village.paths.length,
        linkDoors: this.room?.linkDoors.map((door) => ({ href: door.href, title: door.title })) ?? [],
        decor: this.room?.decor ?? [],
        hatches: this.room?.hatches ?? [],
        room: this.roomPlan && {
          index: this.roomPlan.index,
          width: this.roomPlan.width,
          length: this.roomPlan.length,
          doors: this.roomPlan.doors.map((d) => ({ kind: d.kind, label: d.label, detail: d.detail, href: d.href, pager: d.pager, x: d.x, y: d.y, z: d.z, rotationY: d.rotationY })),
          surfaces: this.building?.model.style,
          posters: this.roomPlan.posters.map((p) => ({
            x: p.x,
            y: p.y,
            z: p.z,
            rotationY: p.rotationY,
            widthM: p.page.widthM,
            heightM: p.page.heightM,
            pxWidth: p.page.pxWidth,
            pxHeight: p.page.pxHeight,
            hotspots: p.page.hotspots,
            formHotspots: p.page.formHotspots ?? [],
            forms: (p.page.forms ?? []).map((f) => f.id),
            text: p.page.items.flatMap((i) => (i.type === 'text' ? [i.text] : [])).join(' '),
            fonts: [...new Set(p.page.items.flatMap((i) => (i.type === 'text' ? [i.font] : [])))],
            images: p.page.items.flatMap((i) => (i.type === 'image' ? [i.src] : [])),
            imageItems: p.page.items.flatMap((i) => (i.type === 'image' ? [i] : [])),
            boxes: p.page.items.flatMap((i) => (i.type === 'box' ? [i] : [])),
            textItems: p.page.items.flatMap((i) => (i.type === 'text' ? [i] : [])),
          })),
        },
        rooms: this.building?.plan.rooms.length ?? 0,
        site: this.building && {
          url: this.building.url,
          title: this.building.model.title,
          palette: this.building.model.palette,
          logo: this.building.model.logo ?? null,
          links: this.building.model.links,
          blocks: this.building.model.blocks.map((b) => b.kind),
        },
      }),
      /**
       * Test/debug seam for the optional source document Stream A will add to SiteModel. Fills it on the
       * cabin actually loaded, then refreshes an open Original panel if any. Does not fetch, execute or sanitize anything.
       */
      setDevelopmentSource: (srcdoc: string, finalUrl = '') => {
        const building = this.building; if (!building) return false;
        (building.model as SiteModel & { source?: { srcdoc: string; finalUrl: string } }).source = { srcdoc, finalUrl };
        if (this.hudOverlay.developmentPanel === 'originalPage') this.hudOverlay.setOriginalPage(originalPageView(this.developmentBuilding()));
        return true;
      },
      clearDevelopmentSource: () => {
        const building = this.building; if (!building) return false;
        delete (building.model as SiteModel & { source?: unknown }).source;
        if (this.hudOverlay.developmentPanel === 'originalPage') this.hudOverlay.setOriginalPage(originalPageView(this.developmentBuilding()));
        return true;
      },
      /** Test/debug only: place the rig exactly and set yaw/stored pitch, for avatar collision/ray proofs. Settles height and derives camera like real setPose + pitch control, but does not clear a scene or save anything. */
      setPoseDebug: (x: number, z: number, yaw: number, pitch = 0) => {
        this.rig.position.x = x;
        this.rig.position.z = z;
        this.yaw = yaw;
        this.pitch = Math.max(-PITCH_LIMIT, Math.min(PITCH_LIMIT, pitch));
        this.pointer = null;
        this.settleHeight();
        this.applyOrientation();
      },
      /** Test/debug only, for trail-arrival failure proofs: make the next building that would be built after a successful commit throw once. */
      failNextBuilding: () => { this.failNextBuildingForTest = true; return true; },
      /** Test/debug only: simulate the avatar-specific part of an XR session without a headset (selection persists, model hides, boom stops). Real XR uses sessionstart/end, never this. */
      setAvatarXr: (presenting: boolean) => {
        this.avatarXrDebug = presenting;
        // Mirror session semantics closely enough for headless inspection: headset pitch is zeroed and desktop boom is not applied; returning to flat re-derives from current rig.
        if (presenting) this.applyXrPresentationCamera(true); // exact same avatar-specific reset/hide/notice path as bindXr sessionstart; no duplicated semantics
        const output = presenting ? this.lastAvatarCamera : this.syncAvatarView();
        return { presenting, output: output ? this.avatarOutputState(output) : null };
      },
      /**
       * Test seam for the headset ray path: builds a ray from the player's eye to the real HUD control,
       * resolves it through Hud.buttonAt, then presses it exactly as a controller selection would.
       */
      activateHudButtonRay: (id: HudControlId): boolean => {
        if (!this.hud.hasButton(id)) return false;
        this.camera.updateMatrixWorld(true);
        const origin = this.camera.getWorldPosition(new THREE.Vector3());
        const target = this.hud.buttonMesh(id).getWorldPosition(new THREE.Vector3());
        const direction = target.sub(origin).normalize();
        const raycaster = new THREE.Raycaster(origin, direction, 0, HUD_REACH);
        const hit = this.hud.buttonAt(raycaster);
        if (hit !== id) return false;
        this.pressHudButton(hit);
        return true;
      },
      /** Test/debug seam for the optional diagnostics Stream A will add to BuildingPlan. */
      setDevelopmentDiagnostics: (diagnostics: { id: string; kind: string; subject: string; action: string; reason: string }[] | null) => {
        const building = this.building; if (!building) return false;
        if (diagnostics === null) delete (building.plan as BuildingPlan & { intelligence?: unknown }).intelligence;
        else (building.plan as BuildingPlan & { intelligence?: { diagnostics: typeof diagnostics } }).intelligence = { diagnostics };
        this.refreshDevelopmentPanel();
        return true;
      },
      /** Stands the player at a point and aims at a target, then real raycasting takes over. */
      aim: (x: number, z: number, target: [number, number, number]) => {
        this.rig.position.x = x;
        this.rig.position.z = z;
        this.settleHeight();
        // Aim through the real avatar camera, including boom shortening/fallback, not the avatar's feet/eye.
        const solved = this.solveAvatarAim(new THREE.Vector3(...target));
        this.yaw = solved.yaw;
        this.pitch = solved.pitch;
        this.pointer = null;
        this.applyOrientation();
      },
      /** The on-screen box of each HUD control, in CSS pixels. */
      hudBounds: () => {
        this.camera.updateMatrixWorld(true);
        const rect = this.renderer.domElement.getBoundingClientRect();
        return this.hud.controls.map((mesh) => {
          const toScreen = (x: number, y: number) => {
            const p = mesh.localToWorld(new THREE.Vector3(x, y, 0)).project(this.camera);
            return { x: rect.left + ((p.x + 1) / 2) * rect.width, y: rect.top + ((1 - p.y) / 2) * rect.height };
          };
          const rotation = mesh.rotation.z;
          mesh.rotation.z = 0;
          mesh.updateMatrixWorld(true);
          const [a, b] = [toScreen(-0.5, 0.5), toScreen(0.5, -0.5)];
          mesh.rotation.z = rotation;
          mesh.updateMatrixWorld(true);
          return { left: a.x, top: a.y, right: b.x, bottom: b.y };
        });
      },
      /** Whether each door in view of the player has its picture painted on. */
      doorPictures: () => this.interactables.flatMap((i) => (i.door ? [{ title: i.resolve(null)?.label ?? '', hasPicture: i.door.hasPicture, pictureSrc: i.door.pictureSrc }] : [])),
      /** Stands in front of the podium looking at a point on its face, given in fractions from top-left. */
      aimAtPodium: (fx: number, fy: number) => {
        const point = this.world.podium.face.localToWorld(new THREE.Vector3((fx - 0.5) * 1.25, (0.5 - fy) * 1.25 * (760 / 1024), 0));
        this.rig.position.set(AT_PODIUM.x, 0, AT_PODIUM.z);
        this.settleHeight();
        // Same contract as aim(): the visible boom camera, not the rig eye, must look at the face.
        const solved = this.solveAvatarAim(point);
        this.yaw = solved.yaw;
        this.pitch = solved.pitch;
        this.pointer = null;
        this.applyOrientation();
      },
      /** Where a breadcrumb appears on screen, in CSS pixels. */
      crumbPoint: (index: number) => {
        this.camera.updateMatrixWorld(true);
        const along = this.hud.crumbPosition(index);
        if (along === null) return null;
        const point = this.hud.crumbsMesh.localToWorld(new THREE.Vector3(along, 0, 0)).project(this.camera);
        const rect = this.renderer.domElement.getBoundingClientRect();
        return { x: rect.left + ((point.x + 1) / 2) * rect.width, y: rect.top + ((1 - point.y) / 2) * rect.height };
      },
      /** Where a position along the speed slider appears on screen, in CSS pixels. */
      sliderPoint: (fraction: number) => {
        this.camera.updateMatrixWorld(true);
        const mesh = this.hud.sliderMesh;
        const point = mesh.localToWorld(new THREE.Vector3(-0.5 + 0.09 + fraction * 0.82, -0.22, 0)).project(this.camera);
        const rect = this.renderer.domElement.getBoundingClientRect();
        return { x: rect.left + ((point.x + 1) / 2) * rect.width, y: rect.top + ((1 - point.y) / 2) * rect.height };
      },
      transparencySliderPoint: (fraction: number) => {
        this.camera.updateMatrixWorld(true);
        const mesh = this.hud.transparencySliderMesh;
        const point = mesh.localToWorld(new THREE.Vector3(-0.5 + 0.09 + fraction * 0.82, -0.22, 0)).project(this.camera);
        const rect = this.renderer.domElement.getBoundingClientRect();
        return { x: rect.left + ((point.x + 1) / 2) * rect.width, y: rect.top + ((1 - point.y) / 2) * rect.height };
      },
      /** Where a HUD button appears on screen, in CSS pixels, for clicking with the real mouse. */
      hudPoint: (id: HudControlId) => {
        this.camera.updateMatrixWorld(true);
        const point = this.hud.buttonMesh(id).getWorldPosition(new THREE.Vector3()).project(this.camera);
        const rect = this.renderer.domElement.getBoundingClientRect();
        return { x: rect.left + ((point.x + 1) / 2) * rect.width, y: rect.top + ((1 - point.y) / 2) * rect.height };
      },
      aimAtFormControl: (formId: string, controlId: string, optionIndex?: number) => this.aimAtFormControl(formId, controlId, optionIndex),
      setReticleHidden: (hidden: boolean) => { this.reticleHidden = hidden; },
      setHeadsetTextEntry: (presenting: boolean) => { this.headsetTextEntryOverride = presenting; },
      aimAtFormKey: (formId: string, key: string) => this.aimAtFormKey(formId, key),
      activate: () => this.activate(),
      siteModel: (url: string) => this.sites.get(url),
      /** RGBA bytes of a region of the frame, in WebGL coordinates (y up). */
      canvasPixels: (x: number, y: number, width = 1, height = 1) => {
        // Render synchronously, because the drawing buffer is cleared after compositing.
        this.renderer.render(this.scene, this.camera);
        const gl = this.renderer.getContext();
        const pixels = new Uint8Array(4 * width * height);
        gl.readPixels(x, y, width, height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
        return Array.from(pixels);
      },
    };
  }
}

/** How often other villages are fetched again: feeds' new items, friends' new links. */
const VILLAGE_REFRESH_MS = 5 * 60 * 1000;

