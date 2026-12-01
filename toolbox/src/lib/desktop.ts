export interface UpdateProgress {
  phase: 'checking' | 'checked' | 'downloading' | 'downloaded' | 'applying' | 'applied' | 'error'
  message?: string
  file?: string
  fileBytes?: number
  fileTotal?: number
  transferred?: number
  total?: number
  percent?: number
}

export interface ChangedFile {
  path: string
  size: number
  sha256: string
}

export interface UpdateCheckResult {
  current: string
  latest: string
  notes: string
  hasUpdate: boolean
  changed: ChangedFile[]
  totalBytes: number
  manifestUrl: string
  route?: 'lan' | 'wan' | 'forced'
  feed?: string
  error?: string
}

export interface UpdateFeeds {
  lan: string
  wan: string
  forced: string | null
  active: { url: string; kind: 'lan' | 'wan' | 'forced' } | null
}

export interface AppInfo {
  version: string
  updateFeeds: UpdateFeeds
  packaged: boolean
  appRoot: string
  installDir: string
  dataDir: string
  portableData: boolean
  quickHotkey?: string
  platform: string
  electron: string
}

/* ------------------------------- 任务编排 ------------------------------- */

export type JobStatus = 'queued' | 'running' | 'succeeded' | 'failed' | 'canceled'

export interface TaskProgress {
  percent: number
  message: string
}

export interface TaskJob {
  id: string
  componentId: string
  title: string
  status: JobStatus
  createdAt: string
  startedAt: string | null
  endedAt: string | null
  exitCode: number | null
  error: string | null
  progress: TaskProgress
  input: Record<string, unknown>
  result: unknown
  logs: number
}

export interface LogEntry {
  t: number
  stream: 'out' | 'err'
  line: string
}

export type ComponentKind = 'inline' | 'node' | 'cli' | 'http' | 'script'

export interface ComponentInfo {
  id: string
  name: string
  kind: ComponentKind
  heavy: boolean
  description: string
  capabilities: string[]
  jobs: number
}

export interface ProbeResult {
  ok: boolean
  detail?: string
  error?: string
}

export interface TasksBridge {
  components(): Promise<ComponentInfo[]>
  list(): Promise<TaskJob[]>
  logs(jobId: string, offset?: number): Promise<{ lines: LogEntry[]; total: number }>
  submit(payload: {
    componentId: string
    title?: string
    input?: Record<string, unknown>
  }): Promise<{ ok: boolean; error?: string; job?: TaskJob }>
  cancel(jobId: string): Promise<{ ok: boolean; error?: string }>
  clear(): Promise<{ ok: boolean }>
  probe(componentId: string): Promise<ProbeResult>
  onChanged(callback: (jobs: TaskJob[]) => void): () => void
  onLog(callback: (payload: { jobId: string; stream: 'out' | 'err'; line: string }) => void): () => void
}

export interface ScriptJob {
  id: string
  name: string
  path: string
  mode: 'internal' | 'window'
  status: 'running' | 'succeeded' | 'failed' | 'canceled'
  startedAt: string
  endedAt: string | null
  exitCode: number | null
  error: string | null
  progress: { percent: number; message: string }
  logs: number
}

export interface ScriptLogEntry {
  t: number
  stream: 'out' | 'err'
  line: string
}

export interface ScriptsBridge {
  list(): Promise<ScriptJob[]>
  logs(id: string, offset?: number): Promise<{ lines: ScriptLogEntry[]; total: number }>
  run(payload: {
    name?: string
    path: string
    args?: string[]
    cwd?: string
    window?: boolean
  }): Promise<{ ok: boolean; error?: string; job?: ScriptJob }>
  cancel(id: string): Promise<{ ok: boolean; error?: string }>
  clear(): Promise<{ ok: boolean }>
  onChanged(callback: (jobs: ScriptJob[]) => void): () => void
  onLog(callback: (payload: { id: string; stream: 'out' | 'err'; line: string }) => void): () => void
}

export interface CommandJob {
  id: string
  name: string
  shell: 'powershell' | 'pwsh' | 'cmd' | 'bash'
  mode: 'internal' | 'window'
  status: 'running' | 'succeeded' | 'failed' | 'canceled'
  startedAt: string
  endedAt: string | null
  exitCode: number | null
  error: string | null
  logs: number
}

export interface CommandLog {
  t: number
  stream: 'out' | 'err'
  line: string
}

export interface CommandRunPayload {
  name?: string
  command: string
  shell?: 'powershell' | 'pwsh' | 'cmd' | 'bash'
  cwd?: string
  window?: boolean
}

export interface CommandsBridge {
  run(payload: CommandRunPayload): Promise<{ ok: boolean; job?: CommandJob; error?: string }>
  cancel(id: string): Promise<{ ok: boolean; error?: string }>
  list(): Promise<CommandJob[]>
  logs(id: string, offset?: number): Promise<{ lines: CommandLog[]; total: number }>
  clear(): Promise<{ ok: boolean }>
  snippetsLoad(): Promise<{
    ok: boolean
    needsLogin?: boolean
    snippets?: Array<{ id: string; name: string; shell: 'powershell' | 'pwsh' | 'cmd' | 'bash'; cwd: string; command: string }>
    error?: string
  }>
  snippetsSave(list: Array<{ id: string; name: string; shell: 'powershell' | 'pwsh' | 'cmd' | 'bash'; cwd: string; command: string }>): Promise<{
    ok: boolean
    needsLogin?: boolean
    count?: number
    error?: string
  }>
  onLog(callback: (payload: { jobId: string; stream: 'out' | 'err'; line: string }) => void): () => void
  onChanged(callback: (job: CommandJob) => void): () => void
}

export interface SoftwareItem {
  id: string
  name: string
  aliases: string[]
  category: string
  publisher: string
  page: string
  url?: string
  fileName?: string
  note?: string
  installed: boolean
  installedVersion?: string
  installedName?: string
  downloaded?: boolean
  custom?: boolean
}

export interface SoftwareCustom {
  id: string
  name: string
  aliases: string[]
  category: string
  publisher: string
  page: string
  url: string
  fileName: string
  note: string
  match: string
}

export interface SoftwareProgress {
  id: string
  received: number
  total: number
  percent: number
  done: boolean
}

export interface SoftwareBridge {
  list(): Promise<SoftwareItem[]>
  customLoad(): Promise<{ ok: boolean; needsLogin?: boolean; items: SoftwareCustom[]; error?: string }>
  customSave(list: SoftwareCustom[]): Promise<{ ok: boolean; local?: boolean; needsLogin?: boolean; items?: SoftwareCustom[]; error?: string }>
  download(id: string): Promise<{ ok: boolean; size?: number; error?: string }>
  cancel(id: string): Promise<{ ok: boolean; error?: string }>
  install(id: string): Promise<{ ok: boolean; error?: string }>
  openPage(id: string): Promise<{ ok: boolean; error?: string }>
  openFolder(id: string): Promise<{ ok: boolean; error?: string }>
  onProgress(callback: (progress: SoftwareProgress) => void): () => void
}

export interface SiteInfo {
  url: string
  kind: 'lan' | 'wan'
}

export interface AuthStatus {
  loggedIn: boolean
  username: string | null
  base: string | null
  loginAt: string | null
}

export interface AuthResult extends AuthStatus {
  ok: boolean
  error?: string
}

export interface AppSettings {
  openAtLogin: boolean
  minimizeToTray: boolean
}

export interface NebulaBridge {
  info(): Promise<AppInfo>
  openExternal(url: string): Promise<boolean>
  openDataDir(): Promise<string>
  openAppWindow(): Promise<{ ok: boolean; error?: string; focused?: boolean }>
  openNoteWindow(): Promise<{ ok: boolean; error?: string; focused?: boolean }>
  pickScript(): Promise<string | null>
  checkUpdate(): Promise<UpdateCheckResult>
  downloadUpdate(): Promise<{ ok?: boolean; error?: string; files?: number; bytes?: number }>
  applyUpdate(): Promise<{ ok?: boolean; error?: string }>
  onUpdateProgress(callback: (progress: UpdateProgress) => void): () => void
  onUpdateAvailable(callback: (result: UpdateCheckResult) => void): () => void
  tasks: TasksBridge
  scripts: ScriptsBridge
  commands: CommandsBridge
  software: SoftwareBridge
  site: {
    resolve(): Promise<SiteInfo>
    openNote(): Promise<{ ok: boolean; error?: string; file?: string }>
  }
  auth: {
    status(): Promise<AuthStatus>
    login(payload: { username: string; password: string }): Promise<AuthResult>
    logout(): Promise<{ ok: boolean }>
    onChanged(callback: (status: AuthStatus) => void): () => void
  }
  onOpenLogin(callback: () => void): () => void
  quick: {
    toggle(): Promise<{ ok: boolean }>
    getHotkey(): Promise<{ accelerator: string }>
    setHotkey(accelerator: string): Promise<{ ok: boolean; accelerator: string; error?: string }>
  }
  onQuickNavigate(callback: (path: string) => void): () => void
  settings: {
    get(): Promise<AppSettings>
    set(patch: Partial<AppSettings>): Promise<AppSettings>
    onChanged(callback: (settings: AppSettings) => void): () => void
  }
  filesearch: {
    search(payload: { query: string; category?: string; limit?: number }): Promise<FileSearchResult>
    preview(file: string): Promise<FilePreview>
    open(file: string): Promise<{ ok: boolean }>
    reveal(file: string): Promise<{ ok: boolean }>
    status(): Promise<{ esFound: boolean; index: FileIndexStatus | null }>
    build(): Promise<{ ok: boolean; error?: string }>
    cancel(): Promise<{ ok: boolean }>
    openWindow(): Promise<{ ok: boolean; focused?: boolean }>
  }
  video: {
    status(): Promise<VideoStatus>
    pickFiles(): Promise<string[]>
    pickOutput(): Promise<string>
    pickFfmpeg(): Promise<{ ok: boolean; path?: string; error?: string }>
    setFfmpeg(bin: string): Promise<{ ok: boolean; error?: string }>
    reveal(file: string): Promise<{ ok: boolean }>
    cancel(): Promise<{ ok: boolean }>
    convert(payload: { files: string[]; options: VideoOptions }): Promise<VideoConvertResult>
    onProgress(callback: (progress: VideoProgress) => void): () => void
  }
  disk: {
    status(): Promise<DiskStatus>
    list(): Promise<DiskInfo[]>
    open(options?: { admin?: boolean }): Promise<{ ok: boolean; error?: string }>
    reveal(): Promise<{ ok: boolean }>
    benchmark(payload: { letter: string; sizeMB?: number; seconds?: number; passes?: number; modes?: string[] }): Promise<DiskBenchResponse>
    cancelBench(): Promise<{ ok: boolean }>
    onBenchProgress(callback: (progress: DiskBenchProgress) => void): () => void
  }
  explore: {
    drives(): Promise<ExploreDrive[]>
    quick(): Promise<ExploreQuick[]>
    list(target: string): Promise<ExploreList>
    analyze(target: string, force?: boolean): Promise<ExploreAnalysis>
    cancel(): Promise<{ ok: boolean }>
    open(target: string): Promise<{ ok: boolean; error?: string }>
    reveal(target: string): Promise<{ ok: boolean }>
    openWithList(file: string): Promise<OpenWithApp[]>
    openWith(file: string, exe: string): Promise<{ ok: boolean; error?: string }>
    openWithDialog(file: string): Promise<{ ok: boolean; error?: string }>
    openWindow(): Promise<{ ok: boolean; focused?: boolean }>
    indexStatus(): Promise<ExploreIndexStatus>
    refreshIndex(): Promise<{ ok: boolean; canceled?: boolean; done?: number; total?: number; error?: string }>
    cancelIndex(): Promise<{ ok: boolean }>
    watch(target: string): Promise<{ ok: boolean; error?: string }>
    unwatch(target: string): Promise<{ ok: boolean }>
    fullIndexStatus(): Promise<ExploreFullIndexStatus>
    buildFullIndex(includeNetwork?: boolean, roots?: string[]): Promise<{ ok: boolean; dirs?: number; bytes?: number; canceled?: boolean; error?: string }>
    cancelFullIndex(): Promise<{ ok: boolean }>
    onFullIndexProgress(callback: (progress: ExploreFullIndexProgress) => void): () => void
    onFullIndexDone(callback: (result: { ok: boolean; dirs?: number; canceled?: boolean; error?: string }) => void): () => void
    onFsChanged(callback: (event: { root: string; path: string; event: string; at: number }) => void): () => void
    onProgress(callback: (progress: ExploreProgress) => void): () => void
    onCacheUpdated(callback: (result: ExploreAnalysis) => void): () => void
    onIndexProgress(callback: (progress: ExploreIndexProgress) => void): () => void
  }
  tool: {
    openWindow(id: string, name?: string): Promise<{ ok: boolean; focused?: boolean; error?: string }>
  }
  organizer: {
    pickFolder(): Promise<string>
    preview(payload: OrganizerPayload): Promise<OrganizerPreview>
    execute(payload: OrganizerPayload): Promise<OrganizerResult>
    cancel(): Promise<{ ok: boolean }>
    undo(id?: string): Promise<{ ok: boolean; error?: string; restored?: number; failed?: number; total?: number }>
    history(): Promise<OrganizerHistoryEntry[]>
    onProgress(callback: (progress: OrganizerProgress) => void): () => void
  }
  filenotes: {
    list(): Promise<FileNote[]>
    add(paths: string | string[]): Promise<{ ok: boolean; added?: number; items?: FileNote[]; error?: string }>
    remove(id: string): Promise<{ ok: boolean; items?: FileNote[] }>
    update(id: string, patch: FileNotePatch): Promise<{ ok: boolean; items?: FileNote[]; error?: string }>
    pickFiles(): Promise<string[]>
    pickFolder(): Promise<string>
    open(id: string): Promise<{ ok: boolean; error?: string }>
    reveal(id: string): Promise<{ ok: boolean }>
    onChanged(callback: () => void): () => void
  }
}

export interface FileNote {
  id: string
  path: string
  title: string
  note: string
  group: string
  createdAt: string
  lastOpenedAt: number
  exists: boolean
  size: number
  mtime: number
  isDir: boolean
}

export interface FileNotePatch {
  title?: string
  note?: string
  group?: string
}

export interface OrganizerRules {
  extensions: string
  keyword: string
  minMB: number
  maxMB: number
  days: number
  structure: 'type' | 'ext' | 'date' | 'fixed'
}

export interface OrganizerPayload {
  source: string
  dest: string
  rules: OrganizerRules
  move: boolean
  recursive: boolean
  conflict: 'skip' | 'rename' | 'overwrite'
}

export interface OrganizerItem {
  from: string
  to: string
  name: string
  ext: string
  size: number
  mtime: number
}

export interface OrganizerPreview {
  ok: boolean
  canceled?: boolean
  items: OrganizerItem[]
  count: number
  bytes: number
  conflicts: number
  error?: string
}

export interface OrganizerProgress {
  phase: 'scan' | 'plan' | 'execute'
  count?: number
  index?: number
  total?: number
  current?: string
}

export interface OrganizerResult {
  ok: boolean
  canceled?: boolean
  moved?: number
  failed?: number
  total?: number
  error?: string
}

export interface OrganizerHistoryEntry {
  id: string
  at: string
  source: string
  dest: string
  mode: 'move' | 'copy'
  count: number
}

export interface ExploreDrive {
  letter: string
  path: string
  total: number
  free: number
}

export interface ExploreQuick {
  label: string
  path: string
}

export interface ExploreEntry {
  name: string
  path: string
  isDir: boolean
  size: number
  mtime: number
  ext: string
}

export interface ExploreList {
  path: string
  entries: ExploreEntry[]
  error?: string
}

export interface ExploreProgress {
  id: number
  bytes: number
  files: number
  dirs: number
  scanned: number
  total?: number
  percent?: number
  current: string
}

export interface ExploreChild {
  name: string
  path: string
  isDir: boolean
  bytes: number
}

export interface ExploreAnalysis {
  ok: boolean
  canceled?: boolean
  path?: string
  bytes: number
  files: number
  dirs: number
  scanned: number
  elapsed?: number
  children?: ExploreChild[]
  error?: string
  cached?: boolean
  updatedAt?: number
  totalEstimate?: number
  indexed?: boolean
}

export interface ExploreIndexProgress {
  done: number
  total: number
  current: string
  percent?: number
  bytes?: number
  estimate?: number
}

export interface ExploreIndexStatus {
  entries: number
  updatedAt: number
  building: boolean
  progress?: ExploreIndexProgress | null
}

export interface ExploreFullIndexProgress {
  percent: number
  drivePercent?: number
  dirs: number
  files: number
  bytes: number
  current: string
  roots: string[]
  rootIndex: number
  rootTotal: number
  rootUsed?: number
}

export interface ExploreFullIndexStatus {
  builtAt: number
  count: number
  building: boolean
  progress?: ExploreFullIndexProgress | null
  error?: string
}

export interface OpenWithApp {
  name: string
  path: string
  default: boolean
}

export interface DiskStatus {
  found: boolean
  path?: string
  dir?: string
  version?: string
  engine?: string
  modes?: { id: string; label: string }[]
}

export interface DiskBenchResult {
  mode: string
  label: string
  rw: 'read' | 'write'
  mbps: number
  iops: number
  latency: number
}

export interface DiskBenchProgress {
  phase: 'start' | 'result' | 'error' | 'done' | 'canceled'
  index?: number
  total?: number
  mode?: string
  rw?: 'read' | 'write'
  label?: string
  result?: DiskBenchResult
  results?: DiskBenchResult[]
  error?: string
}

export interface DiskBenchResponse {
  ok: boolean
  canceled?: boolean
  error?: string
  results?: DiskBenchResult[]
}

export interface DiskInfo {
  letter: string
  name: string
  fs: string
  total: number
  free: number
  type: string
}

export interface VideoFormat {
  id: string
  label: string
}

export interface VideoStatus {
  found: boolean
  path?: string
  version?: string
  bundled?: boolean
  hardware?: { type: string; label: string }
  formats?: VideoFormat[]
}

export interface VideoOptions {
  format: string
  quality: 'high' | 'medium' | 'low'
  height: number
  outputDir?: string
  hardware?: boolean
  copy?: boolean
}

export interface VideoProgress {
  index: number
  total: number
  file: string
  output?: string
  percent: number | null
  speed?: string
  status: 'running' | 'done'
}

export interface VideoResultItem {
  ok: boolean
  file: string
  output?: string
  error?: string
}

export interface VideoConvertResult {
  ok: boolean
  canceled?: boolean
  error?: string
  results?: VideoResultItem[]
}

export interface FileIndexStatus {
  building: boolean
  cancelled?: boolean
  currentDrive: string
  currentFiles: number
  currentDirs?: number
  currentPhase?: 'files' | 'dirs' | ''
  currentStartedAt: number | null
  startedAt: number | null
  finishedAt: number | null
  elapsedMs: number
  completedDrives: number
  totalDrives: number
  indexedFiles: number
  drives: { letter: string; files: number; dirs?: number; format?: number; builtAt: string | null; bytes: number }[]
}

export interface FileSearchItem {
  name: string
  path: string
  dir: string
  ext: string
  isDir?: boolean
  size: number
  mtime: number
}

export interface FileSearchResult {
  items: FileSearchItem[]
  source: 'everything' | 'index'
  total: number
  esFound?: boolean
  error?: string
}

export interface FilePreview {
  name: string
  path: string
  size: number
  mtime: number
  ext: string
  isDir?: boolean
  kind: 'image' | 'text' | 'folder' | 'none'
  dataUrl?: string
  text?: string
}

declare global {
  interface Window {
    nebula?: NebulaBridge
  }
}

/** Electron 桌面端才有；浏览器里为 undefined */
export const bridge: NebulaBridge | undefined = typeof window !== 'undefined' ? window.nebula : undefined

export const isDesktop = Boolean(bridge)
