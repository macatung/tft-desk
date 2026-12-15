import { useState } from 'react';
import { resolveChampionAsset } from '../services/apiClient';
import type { CatalogPayload } from '../types/api';
import { ItemIcon } from './ItemIcon';

interface ChampionAvatarProps {
  catalog: CatalogPayload | null;
  name: string;
  apiName?: string;
  cost?: number;
  stars?: number; // 1 | 2 | 3
  starPriority?: boolean;
  items?: string[];
  size?: 'xs' | 'sm' | 'md' | 'lg';
  showName?: boolean;
  onSelect?: (champName: string) => void;
}

export function costBorderClass(cost: number): string {
  if (cost >= 5) return 'cost-5';
  if (cost === 4) return 'cost-4';
  if (cost === 3) return 'cost-3';
  if (cost === 2) return 'cost-2';
  return 'cost-1';
}

export function ChampionAvatar({
  catalog,
  name,
  apiName,
  cost,
  stars,
  starPriority,
  items,
  size = 'md',
  showName = false,
  onSelect,
}: ChampionAvatarProps) {
  const [imgError, setImgError] = useState(false);
  const asset = resolveChampionAsset(catalog, apiName || name) ?? resolveChampionAsset(catalog, name);
  const resolvedCost = cost ?? asset?.cost ?? 1;
  const displayName = asset?.name || name;
  const starCount = starPriority ? 3 : stars ?? 0;

  const content = (
    <>
      <div className={`champ-avatar-frame avatar-${size} ${costBorderClass(resolvedCost)}`}>
        {asset && !imgError ? (
          <img
            src={asset.iconUrl}
            alt={displayName}
            loading="lazy"
            decoding="async"
            className="champ-avatar-img"
            onError={() => setImgError(true)}
          />
        ) : (
          <span className="champ-avatar-fallback">{displayName.slice(0, 2).toUpperCase()}</span>
        )}
      </div>

      {starCount > 0 && (
        <span
          className={`champ-stars ${starCount >= 3 ? 'star-gold' : ''}`}
          aria-label={`${starCount} sao`}
        >
          {'★'.repeat(Math.min(3, starCount))}
        </span>
      )}

      {items && items.length > 0 && (
        <span className="champ-items-row" aria-label={`Trang bị: ${items.join(', ')}`}>
          {items.slice(0, 3).map((it, idx) => (
            <ItemIcon key={`${it}-${idx}`} catalog={catalog} nameOrId={it} size="xs" />
          ))}
        </span>
      )}

      {showName && <span className="champ-caption">{displayName}</span>}
    </>
  );

  if (onSelect) {
    return (
      <button
        type="button"
        className={`champ-avatar-unit clickable avatar-wrap-${size}`}
        onClick={(e) => {
          e.stopPropagation();
          onSelect(displayName);
        }}
        title={`${displayName} (${resolvedCost} vàng) — Bấm xem chi tiết tướng`}
      >
        {content}
      </button>
    );
  }

  return (
    <div
      className={`champ-avatar-unit avatar-wrap-${size}`}
      title={`${displayName} (${resolvedCost} vàng)`}
    >
      {content}
    </div>
  );
}
