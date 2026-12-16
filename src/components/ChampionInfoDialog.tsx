import { useEffect, useMemo, useRef } from 'react';
import { ArrowRight, Lock, X } from 'lucide-react';
import { resolveChampionAsset } from '../services/apiClient';
import { getSet19UnlockRule } from '../services/set19Unlocks';
import type { CatalogPayload, OwnedMetaComp } from '../types/api';
import { ChampionAvatar, costBorderClass } from './ChampionAvatar';
import { ItemIcon } from './ItemIcon';

interface ChampionInfoDialogProps {
  championName: string | null;
  catalog: CatalogPayload | null;
  comps: OwnedMetaComp[];
  onSelectComp: (comp: OwnedMetaComp) => void;
  onClose: () => void;
}

export function ChampionInfoDialog({
  championName,
  catalog,
  comps,
  onSelectComp,
  onClose,
}: ChampionInfoDialogProps) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (championName && !dialog.open) {
      dialog.showModal();
    } else if (!championName && dialog.open) {
      dialog.close();
    }
  }, [championName]);

  // Light-dismiss fallback when browser lacks native <dialog closedby="any">
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog || 'closedBy' in HTMLDialogElement.prototype) return;

    let pressedOutside = false;
    const isOutside = (e: PointerEvent) => {
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    const onDown = (e: PointerEvent) => {
      pressedOutside = isOutside(e);
    };
    const onUp = (e: PointerEvent) => {
      if (pressedOutside && isOutside(e)) dialog.close();
    };
    dialog.addEventListener('pointerdown', onDown);
    dialog.addEventListener('pointerup', onUp);
    return () => {
      dialog.removeEventListener('pointerdown', onDown);
      dialog.removeEventListener('pointerup', onUp);
    };
  }, []);

  const asset = useMemo(
    () => (championName ? resolveChampionAsset(catalog, championName) : null),
    [catalog, championName]
  );

  const unlockRule = useMemo(
    () => (championName ? getSet19UnlockRule(asset?.name || championName) : null),
    [asset, championName]
  );

  const matchingComps = useMemo(() => {
    if (!championName) return [];
    const target = championName.toLowerCase();
    return comps.filter((c) =>
      c.units.some((u) => u.name.toLowerCase() === target || u.apiName.toLowerCase().includes(target))
    );
  }, [championName, comps]);

  const recommendedBis = useMemo(() => {
    if (!championName) return [];
    const target = championName.toLowerCase();
    const builds: Array<{ compName: string; items: string[]; avg: number }> = [];
    for (const c of matchingComps) {
      for (const b of c.bisBuilds) {
        if (b.unitName.toLowerCase() === target) {
          builds.push({ compName: c.nameVi, items: b.items, avg: b.avg });
        }
      }
    }
    return builds;
  }, [championName, matchingComps]);

  return (
    <dialog
      ref={dialogRef}
      className="app-dialog champ-info-dialog"
      aria-labelledby="champ-dialog-title"
      {...({ closedby: 'any' } as Record<string, string>)}
      onClose={onClose}
    >
      {championName && (
        <>
          <div className="dialog-head">
            <div className="toolbar-group">
              <ChampionAvatar
                catalog={catalog}
                name={championName}
                cost={asset?.cost}
                size="md"
              />
              <div>
                <h1 id="champ-dialog-title" className="dialog-title">
                  {asset?.name || championName}
                </h1>
                <div className="panel-meta">
                  Mốc {asset?.cost ?? '?'} vàng · Riot Data Dragon {catalog?.ddragonVersion || ''}
                </div>
              </div>
            </div>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={() => dialogRef.current?.close()}
              aria-label="Đóng thông tin tướng"
            >
              <X size={16} aria-hidden="true" />
            </button>
          </div>

          <div className="dialog-body scroller">
            {asset?.splashUrl && (
              <div className={`champ-splash-wrap ${costBorderClass(asset.cost)}`}>
                <img
                  src={asset.splashUrl}
                  alt={`Ảnh minh họa ${asset.name}`}
                  className="champ-splash-img"
                />
              </div>
            )}

            {unlockRule && (
              <div className="unlock-dialog-card">
                <div className="toolbar-group" style={{ gap: '6px' }}>
                  <Lock size={14} style={{ color: 'var(--accent)', flexShrink: 0 }} aria-hidden="true" />
                  <strong>
                    Tướng Mở Khóa Mùa 19 ({unlockRule.cost}G · {unlockRule.shortTag})
                  </strong>
                </div>
                <p style={{ margin: '4px 0 0', fontSize: '12.5px', lineHeight: 1.5 }}>
                  <strong>Điều kiện:</strong> {unlockRule.conditionVi} Hoàn thành xong sẽ{' '}
                  <strong>chắc chắn xuất hiện ở ô cuối cửa hàng kế tiếp</strong>.
                </p>
              </div>
            )}

            {recommendedBis.length > 0 && (
              <div>
                <div className="meta-subhead">Đồ chuẩn chủ lực (BiS từ D1 Meta)</div>
                <div className="bis-list">
                  {recommendedBis.map((b, idx) => (
                    <div key={idx} className="craft-row">
                      <div>
                        <div className="craft-name">{b.compName}</div>
                        <div className="craft-recipe">{b.items.join(' + ')}</div>
                      </div>
                      <div className="toolbar-group">
                        {b.items.map((it, i) => (
                          <ItemIcon key={`${it}-${i}`} catalog={catalog} nameOrId={it} size="sm" />
                        ))}
                        <span className="mono panel-meta">Avg {b.avg.toFixed(2)}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div>
              <div className="meta-subhead">
                Đội hình Meta đang dùng {asset?.name || championName} ({matchingComps.length})
              </div>
              {matchingComps.length === 0 ? (
                <div className="panel-meta">
                  Tướng này hiện chưa nằm trong top khung mẫu của bảng D1 — hãy chạy đồng bộ Riot
                  API để cập nhật thêm bài mới.
                </div>
              ) : (
                <div className="forge-comp-list">
                  {matchingComps.map((c) => (
                    <div key={c.id} className="forge-comp-chip">
                      <span className={`tier-badge tier-${c.tier.toLowerCase()}`}>{c.tier}</span>
                      <div style={{ flex: 1 }}>
                        <strong>{c.nameVi}</strong>
                        <div className="panel-meta">
                          {c.playstyle} · Avg {c.avgPlace.toFixed(2)} · Top4 {c.top4Rate}%
                        </div>
                      </div>
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => {
                          onSelectComp(c);
                          dialogRef.current?.close();
                        }}
                      >
                        <span>Xem bài</span>
                        <ArrowRight size={13} aria-hidden="true" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </>
      )}
    </dialog>
  );
}
