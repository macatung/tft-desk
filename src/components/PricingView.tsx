import { Check, ShieldCheck } from 'lucide-react';
import type { PlanMode, QuotaStatus } from '../types/api';

interface PricingViewProps {
  plan: PlanMode;
  quota: QuotaStatus | null;
  onChangePlan: (plan: PlanMode) => void;
}

export function PricingView({ plan, quota, onChangePlan }: PricingViewProps) {
  return (
    <div className="page-container">
      <section className="pricing-hero">
        <span className="eyebrow-tag">Mô hình kinh doanh hợp lệ Riot Developer Policy</span>
        <h1>Gói Miễn Phí (có Ads Web) &amp; Gói Pro</h1>
        <p>
          Đáp ứng đầy đủ yêu cầu kiếm tiền của Riot Games: luôn có gói Miễn phí đầy đủ giá trị, chỉ
          đặt quảng cáo ngoài màn hình game, và thu phí cho phân tích AI có giá trị gia tăng thực
          sự.
        </p>
      </section>

      <div className="pricing-grid">
        <article className={`pricing-card ${plan === 'free' ? 'active' : ''}`}>
          <div className="pricing-head">
            <div>
              <h2>Miễn Phí (Free)</h2>
              <p className="pricing-desc">Đầy đủ tra cứu Meta &amp; AI Coach cơ bản hằng ngày</p>
            </div>
            <div className="pricing-price mono">0đ</div>
          </div>

          <ul className="pricing-list">
            <li>
              <Check size={14} aria-hidden="true" /> Tra cứu toàn bộ bảng Meta tự thống kê &amp; Xếp
              bài mẫu 4×7
            </li>
            <li>
              <Check size={14} aria-hidden="true" /> Xưởng ghép mảnh trang bị &amp; công thức tiếng
              Việt
            </li>
            <li>
              <Check size={14} aria-hidden="true" /> Tra cứu lịch sử 8 trận gần nhất qua Riot ID
            </li>
            <li>
              <Check size={14} aria-hidden="true" /> 5 lượt AI chấm điểm &amp; hỏi chiến thuật mỗi
              ngày (model nhanh)
            </li>
            <li>
              <Check size={14} aria-hidden="true" /> Hỗ trợ duy trì qua vị trí Google AdSense ngoài
              game
            </li>
          </ul>

          <button
            type="button"
            className={`btn ${plan === 'free' ? 'btn-primary' : ''}`}
            onClick={() => onChangePlan('free')}
          >
            {plan === 'free' ? 'Đang xem chế độ Free' : 'Chuyển xem thử chế độ Free'}
          </button>
        </article>

        <article className={`pricing-card pro ${plan === 'pro' ? 'active' : ''}`}>
          <div className="pricing-head">
            <div>
              <h2>Tactician Pro</h2>
              <p className="pricing-desc">Dành cho người chơi leo rank nghiêm túc, không quảng cáo</p>
            </div>
            <div className="pricing-price mono">
              49.000đ<span>/tháng</span>
            </div>
          </div>

          <ul className="pricing-list">
            <li>
              <Check size={14} aria-hidden="true" /> Tắt 100% quảng cáo trên toàn bộ trang web
            </li>
            <li>
              <Check size={14} aria-hidden="true" /> 100 lượt AI Coach mỗi ngày — định tuyến thông
              minh DeepSeek V4.1-Flash (Vision/In-game) &amp; DeepSeek V4-Pro (Giáo án sâu)
            </li>
            <li>
              <Check size={14} aria-hidden="true" /> Phân tích sâu chuỗi 15–20 trận gần nhất &amp;
              phát hiện lỗi kinh tế lặp lại
            </li>
            <li>
              <Check size={14} aria-hidden="true" /> Cá nhân hóa giáo án 5 trận kế tiếp theo đúng
              bể tướng tủ
            </li>
            <li>
              <Check size={14} aria-hidden="true" /> Ưu tiên tốc độ phản hồi trên Cloudflare Workers
              Edge
            </li>
          </ul>

          <button
            type="button"
            className={`btn ${plan === 'pro' ? 'btn-primary' : 'btn-primary'}`}
            onClick={() => onChangePlan('pro')}
          >
            {plan === 'pro' ? 'Đang xem chế độ Pro (Preview)' : 'Bật xem thử giao diện Pro'}
          </button>
        </article>
      </div>

      <section className="compliance-box">
        <div className="panel-title" style={{ marginBottom: '8px' }}>
          <ShieldCheck size={15} style={{ color: 'var(--success)' }} aria-hidden="true" />
          <span>Trạng thái kiến trúc &amp; Checklist đưa lên Production</span>
        </div>
        <div className="compliance-grid mono">
          <div>
            <strong>Cloudflare Worker + D1:</strong> Đang hoạt động ({quota?.activeModel || 'Gemini 4'})
          </div>
          <div>
            <strong>Riot Official API Key:</strong>{' '}
            {quota?.riotApiConfigured ? 'Đã cấu hình' : 'Chưa gắn secret (đang chạy dữ liệu mẫu)'}
          </div>
          <div>
            <strong>Server-side AI Key:</strong>{' '}
            {quota?.aiConfigured ? 'Đã bảo vệ trong Worker secret' : 'Chưa gắn secret (chạy bộ phân tích D1)'}
          </div>
          <div>
            <strong>Riot Policy Compliance:</strong> Không auto-scan trong trận · Không winrate Lõi · Không Ads in-game
          </div>
        </div>
      </section>
    </div>
  );
}
