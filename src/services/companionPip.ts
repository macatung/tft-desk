import { resolveChampionAsset, resolveItemAsset } from './apiClient';
import type {
  BuilderUnitPlacement,
  CatalogPayload,
  CompHexPos,
  LiveStageId,
  OwnedMetaComp,
} from '../types/api';

export interface MiniCompanionPayload {
  title: string;
  playstyle: string;
  subtitle?: string;
  stage?: LiveStageId;
  stageTip?: string;
  mirrored?: boolean;
  counterPresetLabel?: string;
  latestVoiceReply?: string;
  craftableBisSet?: string[];
  checkedUnitNames?: string[];
  positioning?: Array<{ unitName: string; cost: number; row: number; col: number }>;
  units: Array<{
    name: string;
    cost: number;
    stars?: number;
    iconUrl?: string;
    items: Array<{ name: string; iconUrl?: string }>;
  }>;
  levelTimings: Array<{ level: number; stageRound: string }>;
  traits: Array<{ name: string; count: number }>;
}

export interface LivePipHandlers {
  onPrevStage?: () => void;
  onNextStage?: () => void;
  onToggleMirror?: () => void;
  onCyclePreset?: () => void;
  onToggleUnitChecked?: (unitName: string) => void;
  onQuickVoiceTrigger?: () => void;
  onClose?: () => void;
}

interface DocumentPiPWindowApi {
  requestWindow: (opts: { width: number; height: number }) => Promise<Window>;
}

function getCostColor(cost: number): string {
  if (cost >= 5) return '#d4a853';
  if (cost === 4) return '#a855f7';
  if (cost === 3) return '#3b82f6';
  if (cost === 2) return '#22c55e';
  return '#64748b';
}

export function buildCompanionFromComp(
  comp: OwnedMetaComp,
  catalog: CatalogPayload | null,
  liveOpts?: {
    stage?: LiveStageId;
    stageTip?: string;
    mirrored?: boolean;
    counterPresetLabel?: string;
    positioning?: CompHexPos[];
    checkedUnitNames?: string[];
    craftableBisSet?: string[];
    latestVoiceReply?: string;
  }
): MiniCompanionPayload {
  const bisMap = new Map(comp.bisBuilds.map((b) => [b.unitName.toLowerCase(), b.items]));
  return {
    title: `[${comp.tier}] ${comp.nameVi}`,
    playstyle: comp.playstyle,
    subtitle: `Avg ${comp.avgPlace.toFixed(2)} · Top4 ${comp.top4Rate}%`,
    stage: liveOpts?.stage,
    stageTip: liveOpts?.stageTip,
    mirrored: liveOpts?.mirrored,
    counterPresetLabel: liveOpts?.counterPresetLabel,
    positioning: liveOpts?.positioning ?? comp.positioning,
    checkedUnitNames: liveOpts?.checkedUnitNames,
    craftableBisSet: liveOpts?.craftableBisSet,
    latestVoiceReply: liveOpts?.latestVoiceReply,
    units: comp.units.map((u) => {
      const champ = resolveChampionAsset(catalog, u.apiName || u.name);
      const unitItems = bisMap.get(u.name.toLowerCase()) ?? [];
      return {
        name: champ?.name || u.name,
        cost: u.cost,
        stars: u.starPriority ? 3 : 2,
        iconUrl: champ?.iconUrl,
        items: unitItems.slice(0, 3).map((it) => ({
          name: it,
          iconUrl: resolveItemAsset(catalog, it)?.iconUrl,
        })),
      };
    }),
    levelTimings: comp.levelTimings,
    traits: comp.traits.map((t) => ({ name: t.name, count: t.level })),
  };
}

export function buildCompanionFromBuilder(
  title: string,
  playstyle: string,
  board: BuilderUnitPlacement[],
  activeTraits: Array<{ name: string; count: number }>,
  catalog: CatalogPayload | null
): MiniCompanionPayload {
  return {
    title: title.trim() || 'Khung bài Team Builder',
    playstyle,
    subtitle: `${board.length} tướng · Tham khảo thủ công`,
    positioning: board.map((u) => ({
      unitName: u.unitName,
      cost: u.cost,
      row: u.row,
      col: u.col,
    })),
    units: board.map((u) => {
      const champ = resolveChampionAsset(catalog, u.apiName || u.unitName);
      return {
        name: champ?.name || u.unitName,
        cost: u.cost,
        stars: u.stars,
        iconUrl: champ?.iconUrl,
        items: u.items.slice(0, 3).map((it) => ({
          name: it,
          iconUrl: resolveItemAsset(catalog, it)?.iconUrl,
        })),
      };
    }),
    levelTimings: [
      { level: 5, stageRound: '2-5' },
      { level: 6, stageRound: '3-2' },
      { level: 7, stageRound: '3-6' },
      { level: 8, stageRound: '4-2' },
    ],
    traits: activeTraits.slice(0, 5),
  };
}

function renderCompanionDocument(
  win: Window,
  payload: MiniCompanionPayload,
  handlers?: LivePipHandlers
): void {
  const doc = win.document;
  doc.title = `${payload.title} · Tactician Desk Live HUD`;
  doc.head.replaceChildren();
  doc.body.replaceChildren();

  const style = doc.createElement('style');
  style.textContent = `
    * { box-sizing: border-box; }
    body {
      margin: 0;
      padding: 11px;
      background: #0d1015;
      color: #edf1f7;
      font-family: "Be Vietnam Pro", system-ui, -apple-system, sans-serif;
      font-size: 12px;
      line-height: 1.4;
    }
    .hdr {
      display: flex;
      justify-content: space-between;
      align-items: flex-start;
      gap: 8px;
      padding-bottom: 8px;
      border-bottom: 1px solid #232a36;
      margin-bottom: 8px;
    }
    .title { font-size: 14px; font-weight: 700; color: #f8fafc; }
    .sub { font-size: 11px; color: #94a3b8; margin-top: 2px; }
    .badge {
      padding: 2px 6px;
      border-radius: 4px;
      border: 1px solid #22c55e;
      color: #4ade80;
      font-size: 9.5px;
      font-weight: 700;
      white-space: nowrap;
    }
    .stage-bar {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 6px;
      padding: 6px 8px;
      border-radius: 6px;
      background: #141923;
      border: 1px solid #263040;
      margin-bottom: 8px;
    }
    .stage-val { font-weight: 800; color: #d4a853; font-size: 12.5px; }
    .stage-tip { font-size: 11px; color: #cbd5e1; margin-bottom: 8px; padding: 6px 8px; border-left: 2px solid #d4a853; background: #141923; border-radius: 4px; }
    .ctrl-btn {
      border: 1px solid #334155;
      background: #1a2130;
      color: #edf1f7;
      border-radius: 4px;
      padding: 3px 8px;
      font-size: 11px;
      font-weight: 600;
      cursor: pointer;
    }
    .ctrl-btn:hover { border-color: #d4a853; color: #d4a853; }
    .ctrl-btn.primary { background: #d4a853; color: #0d1015; border-color: #d4a853; }
    .sec-lbl {
      display: flex;
      justify-content: space-between;
      align-items: center;
      font-size: 10px;
      font-weight: 700;
      text-transform: uppercase;
      letter-spacing: 0.05em;
      color: #94a3b8;
      margin: 8px 0 5px;
    }
    .grid {
      display: grid;
      grid-template-columns: repeat(4, minmax(0, 1fr));
      gap: 6px;
    }
    .unit-btn {
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 2px;
      padding: 5px 3px;
      border-radius: 6px;
      border: 1px solid #263040;
      background: #141923;
      color: #edf1f7;
      cursor: pointer;
      position: relative;
    }
    .unit-btn:hover { border-color: #d4a853; }
    .unit-btn.done { opacity: 0.45; border-color: #22c55e; }
    .unit-btn.done::after {
      content: "✓";
      position: absolute;
      top: 2px;
      right: 4px;
      font-size: 11px;
      font-weight: 800;
      color: #22c55e;
    }
    .avatar {
      width: 36px;
      height: 36px;
      border-radius: 5px;
      border: 2px solid #64748b;
      object-fit: cover;
      background: #0b0e14;
    }
    .uname {
      font-size: 10px;
      font-weight: 600;
      max-width: 100%;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .stars { font-size: 8.5px; color: #f59e0b; line-height: 1; }
    .items { display: flex; gap: 2px; margin-top: 1px; }
    .it-img {
      width: 15px;
      height: 15px;
      border-radius: 3px;
      border: 1px solid #334155;
      object-fit: cover;
    }
    .it-img.ready { border-color: #22c55e; box-shadow: 0 0 0 1px #22c55e; }
    .mini-board {
      display: flex;
      flex-direction: column;
      gap: 3px;
      padding: 6px;
      border-radius: 6px;
      background: #141923;
      border: 1px solid #263040;
    }
    .mini-row {
      display: grid;
      grid-template-columns: repeat(7, minmax(0, 1fr));
      gap: 3px;
    }
    .mini-row.offset { padding-left: 8px; }
    .mini-cell {
      height: 22px;
      border-radius: 3px;
      background: #0d1015;
      border: 1px solid #1f2735;
      font-size: 8.5px;
      font-weight: 700;
      display: grid;
      place-items: center;
      overflow: hidden;
      color: #cbd5e1;
      padding: 0 2px;
      white-space: nowrap;
      text-overflow: ellipsis;
    }
    .mini-cell.occ { background: #1e2636; border-width: 1.5px; }
    .voice-box {
      margin-top: 8px;
      padding: 7px 8px;
      border-radius: 6px;
      background: #141923;
      border: 1px solid #263040;
      display: flex;
      flex-direction: column;
      gap: 5px;
    }
    .voice-reply { font-size: 11px; color: #e2e8f0; }
    .pills { display: flex; flex-wrap: wrap; gap: 4px; }
    .pill {
      padding: 2px 6px;
      border-radius: 4px;
      background: #161c27;
      border: 1px solid #263040;
      font-size: 10.5px;
      color: #cbd5e1;
    }
    .pill strong { color: #d4a853; }
    .foot {
      margin-top: 9px;
      padding-top: 7px;
      border-top: 1px solid #232a36;
      font-size: 9.5px;
      color: #64748b;
      display: flex;
      justify-content: space-between;
      align-items: center;
      gap: 6px;
    }
  `;
  doc.head.appendChild(style);

  // Header
  const hdr = doc.createElement('div');
  hdr.className = 'hdr';
  const hdrLeft = doc.createElement('div');
  const titleEl = doc.createElement('div');
  titleEl.className = 'title';
  titleEl.textContent = payload.title;
  const subEl = doc.createElement('div');
  subEl.className = 'sub';
  subEl.textContent = `${payload.playstyle}${payload.subtitle ? ` · ${payload.subtitle}` : ''}`;
  hdrLeft.append(titleEl, subEl);

  const badge = doc.createElement('span');
  badge.className = 'badge';
  badge.textContent = 'RANKED SAFE · 0 ADS';
  hdr.append(hdrLeft, badge);
  doc.body.appendChild(hdr);

  // Live Stage control bar (2-way synced when handlers provided)
  if (payload.stage) {
    const stageBar = doc.createElement('div');
    stageBar.className = 'stage-bar';

    const prevBtn = doc.createElement('button');
    prevBtn.type = 'button';
    prevBtn.className = 'ctrl-btn';
    prevBtn.textContent = '◀ Vòng trước';
    if (handlers?.onPrevStage) prevBtn.addEventListener('click', handlers.onPrevStage);

    const stVal = doc.createElement('span');
    stVal.className = 'stage-val';
    stVal.textContent = `Vòng ${payload.stage}`;

    const nextBtn = doc.createElement('button');
    nextBtn.type = 'button';
    nextBtn.className = 'ctrl-btn';
    nextBtn.textContent = 'Vòng sau ▶';
    if (handlers?.onNextStage) nextBtn.addEventListener('click', handlers.onNextStage);

    stageBar.append(prevBtn, stVal, nextBtn);
    doc.body.appendChild(stageBar);
  }

  if (payload.stageTip) {
    const tipEl = doc.createElement('div');
    tipEl.className = 'stage-tip';
    tipEl.textContent = payload.stageTip;
    doc.body.appendChild(tipEl);
  }

  // Manual Unit Checklist
  const checkedSet = new Set(payload.checkedUnitNames ?? []);
  const craftableSet = new Set((payload.craftableBisSet ?? []).map((x) => x.toLowerCase()));

  const uLbl = doc.createElement('div');
  uLbl.className = 'sec-lbl';
  const uLeft = doc.createElement('span');
  uLeft.textContent = `Checklist mua tướng (${checkedSet.size}/${payload.units.length})`;
  uLbl.appendChild(uLeft);
  doc.body.appendChild(uLbl);

  const grid = doc.createElement('div');
  grid.className = 'grid';

  for (const u of payload.units) {
    const btn = doc.createElement('button');
    btn.type = 'button';
    btn.className = `unit-btn ${checkedSet.has(u.name) ? 'done' : ''}`;
    btn.title = `${u.name} (${u.cost}G) — Bấm đánh dấu đã mua`;
    btn.addEventListener('click', () => {
      if (handlers?.onToggleUnitChecked) {
        handlers.onToggleUnitChecked(u.name);
      } else {
        btn.classList.toggle('done');
      }
    });

    if (u.iconUrl) {
      const img = doc.createElement('img');
      img.className = 'avatar';
      img.src = u.iconUrl;
      img.alt = u.name;
      img.style.borderColor = getCostColor(u.cost);
      btn.appendChild(img);
    }

    if (u.stars && u.stars >= 3) {
      const st = doc.createElement('span');
      st.className = 'stars';
      st.textContent = '★★★';
      btn.appendChild(st);
    }

    const nameEl = doc.createElement('span');
    nameEl.className = 'uname';
    nameEl.textContent = u.name;
    btn.appendChild(nameEl);

    if (u.items.length > 0) {
      const itRow = doc.createElement('span');
      itRow.className = 'items';
      for (const it of u.items) {
        if (it.iconUrl) {
          const itImg = doc.createElement('img');
          itImg.className = `it-img ${craftableSet.has(it.name.toLowerCase()) ? 'ready' : ''}`;
          itImg.src = it.iconUrl;
          itImg.alt = it.name;
          itImg.title = craftableSet.has(it.name.toLowerCase())
            ? `${it.name} (GHÉP ĐƯỢC NGAY!)`
            : it.name;
          itRow.appendChild(itImg);
        }
      }
      btn.appendChild(itRow);
    }

    grid.appendChild(btn);
  }
  doc.body.appendChild(grid);

  // Compact 4x7 Mini Board + Mirror Button
  if (payload.positioning && payload.positioning.length > 0) {
    const bLbl = doc.createElement('div');
    bLbl.className = 'sec-lbl';
    const bTitle = doc.createElement('span');
    bTitle.textContent = `Xếp bài 4×7 · ${payload.counterPresetLabel || (payload.mirrored ? 'Lật gương' : 'Chuẩn')}`;
    bLbl.appendChild(bTitle);
    const bActions = doc.createElement('span');
    bActions.style.display = 'inline-flex';
    bActions.style.gap = '4px';
    if (handlers?.onCyclePreset) {
      const cycBtn = doc.createElement('button');
      cycBtn.type = 'button';
      cycBtn.className = 'ctrl-btn';
      cycBtn.textContent = 'Đổi thế Counter';
      cycBtn.addEventListener('click', handlers.onCyclePreset);
      bActions.appendChild(cycBtn);
    } else if (handlers?.onToggleMirror) {
      const mirBtn = doc.createElement('button');
      mirBtn.type = 'button';
      mirBtn.className = 'ctrl-btn';
      mirBtn.textContent = '⇄ Lật trái/phải';
      mirBtn.addEventListener('click', handlers.onToggleMirror);
      bActions.appendChild(mirBtn);
    }
    bLbl.appendChild(bActions);
    doc.body.appendChild(bLbl);

    const posMap = new Map(payload.positioning.map((p) => [`${p.row}-${p.col}`, p]));
    const boardEl = doc.createElement('div');
    boardEl.className = 'mini-board';
    for (let r = 0; r < 4; r++) {
      const rowEl = doc.createElement('div');
      rowEl.className = `mini-row ${r % 2 === 1 ? 'offset' : ''}`;
      for (let c = 0; c < 7; c++) {
        const cell = doc.createElement('div');
        const u = posMap.get(`${r}-${c}`);
        cell.className = `mini-cell ${u ? 'occ' : ''}`;
        if (u) {
          cell.style.borderColor = getCostColor(u.cost);
          cell.textContent = u.unitName.slice(0, 6);
          cell.title = `${u.unitName} (H${r + 1}·Ô${c + 1})`;
        }
        rowEl.appendChild(cell);
      }
      boardEl.appendChild(rowEl);
    }
    doc.body.appendChild(boardEl);
  }

  // Quick Voice Reference Trigger right inside PiP
  if (handlers?.onQuickVoiceTrigger || payload.latestVoiceReply) {
    const vBox = doc.createElement('div');
    vBox.className = 'voice-box';
    if (handlers?.onQuickVoiceTrigger) {
      const vBtn = doc.createElement('button');
      vBtn.type = 'button';
      vBtn.className = 'ctrl-btn primary';
      vBtn.textContent = '🎤 Hỏi nhanh Sổ Tay (Giọng nói)';
      vBtn.addEventListener('click', handlers.onQuickVoiceTrigger);
      vBox.appendChild(vBtn);
    }
    if (payload.latestVoiceReply) {
      const vRep = doc.createElement('div');
      vRep.className = 'voice-reply';
      vRep.textContent = payload.latestVoiceReply;
      vBox.appendChild(vRep);
    }
    doc.body.appendChild(vBox);
  }

  // Level timings
  if (payload.levelTimings.length > 0) {
    const lLbl = doc.createElement('div');
    lLbl.className = 'sec-lbl';
    lLbl.textContent = 'Mốc lên cấp chuẩn';
    doc.body.appendChild(lLbl);

    const pills = doc.createElement('div');
    pills.className = 'pills';
    for (const lv of payload.levelTimings) {
      const p = doc.createElement('span');
      p.className = 'pill';
      p.textContent = `Lv${lv.level}: `;
      const strong = doc.createElement('strong');
      strong.textContent = lv.stageRound;
      p.appendChild(strong);
      pills.appendChild(p);
    }
    doc.body.appendChild(pills);
  }

  // Footer
  const foot = doc.createElement('div');
  foot.className = 'foot';
  const note = doc.createElement('span');
  note.textContent = 'Tactician Desk PiP · Không đọc bộ nhớ game · Chuẩn Riot Policy';
  foot.appendChild(note);
  doc.body.appendChild(foot);
}

/**
 * 2-Way Live-Synced Document Picture-in-Picture HUD Controller.
 * Keeps the PiP window open and re-renders seamlessly whenever Live Coach state changes.
 */
export class LivePipController {
  private win: Window | null = null;
  private handlers: LivePipHandlers = {};

  get isOpen(): boolean {
    return Boolean(this.win && !this.win.closed);
  }

  async openOrUpdate(
    payload: MiniCompanionPayload,
    handlers: LivePipHandlers
  ): Promise<{ mode: 'pip' | 'popup'; ok: boolean; error?: string }> {
    this.handlers = handlers;

    if (this.win && !this.win.closed) {
      renderCompanionDocument(this.win, payload, this.handlers);
      this.win.focus();
      return { mode: 'pip', ok: true };
    }

    const docPip = (window as unknown as { documentPictureInPicture?: DocumentPiPWindowApi })
      .documentPictureInPicture;

    if (docPip && typeof docPip.requestWindow === 'function') {
      try {
        const pipWin = await docPip.requestWindow({ width: 400, height: 610 });
        this.win = pipWin;
        pipWin.addEventListener('pagehide', () => {
          this.win = null;
          this.handlers.onClose?.();
        });
        renderCompanionDocument(pipWin, payload, this.handlers);
        return { mode: 'pip', ok: true };
      } catch {
        // Fallback to popup
      }
    }

    const popup = window.open(
      '',
      'tactician-desk-live-pip',
      'width=410,height=620,menubar=no,toolbar=no,location=no,status=no'
    );
    if (!popup) {
      return {
        mode: 'popup',
        ok: false,
        error: 'Trình duyệt đã chặn cửa sổ nổi. Hãy cho phép Popup để mở Live PiP HUD.',
      };
    }
    this.win = popup;
    popup.addEventListener('beforeunload', () => {
      this.win = null;
      this.handlers.onClose?.();
    });
    renderCompanionDocument(popup, payload, this.handlers);
    return { mode: 'popup', ok: true };
  }

  sync(payload: MiniCompanionPayload, handlers?: LivePipHandlers): void {
    if (handlers) this.handlers = handlers;
    if (!this.win || this.win.closed) return;
    renderCompanionDocument(this.win, payload, this.handlers);
  }

  close(): void {
    if (this.win && !this.win.closed) {
      this.win.close();
    }
    this.win = null;
  }
}

export async function openMiniCompanion(
  payload: MiniCompanionPayload
): Promise<{ mode: 'pip' | 'popup'; ok: boolean; error?: string }> {
  const controller = new LivePipController();
  return controller.openOrUpdate(payload, {});
}
