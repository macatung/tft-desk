import { useState } from 'react';
import { resolveItemAsset } from '../services/apiClient';
import type { CatalogPayload } from '../types/api';

interface ItemIconProps {
  catalog: CatalogPayload | null;
  nameOrId: string;
  size?: 'xs' | 'sm' | 'md';
  title?: string;
}

export function ItemIcon({ catalog, nameOrId, size = 'sm', title }: ItemIconProps) {
  const [failed, setFailed] = useState(false);
  const asset = resolveItemAsset(catalog, nameOrId);
  const label = title || asset?.name || nameOrId;

  if (!asset || failed) {
    return (
      <span className={`item-icon-fallback item-size-${size}`} title={label}>
        {label.slice(0, 2).toUpperCase()}
      </span>
    );
  }

  return (
    <img
      src={asset.iconUrl}
      alt={label}
      title={label}
      loading="lazy"
      decoding="async"
      className={`item-icon-img item-size-${size}`}
      onError={() => setFailed(true)}
    />
  );
}
