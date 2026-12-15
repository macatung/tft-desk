import type { PlanMode } from '../types/api';

interface AdBannerSlotProps {
  plan: PlanMode;
  slotName: string;
  onUpgradeClick: () => void;
}

/**
 * Web-only Advertisement slot compliant with Riot Games Monetization Policy:
 * - Displayed exclusively outside of game client / in-game overlays.
 * - Automatically hidden on Pro tier.
 * - Replace inner body with Google AdSense <ins class="adsbygoogle"> in production.
 */
export function AdBannerSlot({ plan, slotName, onUpgradeClick }: AdBannerSlotProps) {
  if (plan === 'pro') return null;

  return (
    <aside className="ad-slot" aria-label={`Vị trí quảng cáo ${slotName}`}>
      <div className="ad-slot-left">
        <span className="ad-label mono">AD · {slotName}</span>
        <span className="ad-text">
          Khu vực gắn Google AdSense trên Web (chỉ hiển thị ngoài game cho gói Miễn phí — đúng chuẩn
          chính sách Riot Games).
        </span>
      </div>
      <button type="button" className="btn btn-sm" onClick={onUpgradeClick}>
        Bỏ quảng cáo với Pro
      </button>
    </aside>
  );
}
