import { ArrowRight, ShieldCheck, Wallet } from 'lucide-react'
import { type FormEvent, useState } from 'react'
import { api } from './api'
import { compatibility, money, pct } from './i18n'
import { useFin } from './state'
import type { Portfolio, Simulation } from './types'
import { ErrorNotice, Notice, SectionTitle, Stat } from './ui'

type Estimate = Pick<Portfolio, 'allocations' | 'weights' | 'as_of' | 'volatility' | 'diagnostics'>
type Preview = { recommendation: Estimate; portfolio: Estimate; execution: string; basis: string }
type Draft = Record<string, string>

export function PaperPortfolioSetup({ onOpen, onClose }: {
  onOpen: (position: Simulation) => void
  onClose: () => void
}) {
  const { t, lang, profile, market } = useFin()
  const [start, setStart] = useState('2025-10-01')
  const [amount, setAmount] = useState(String(profile?.investment?.amount ?? 10000))
  const [months, setMonths] = useState('12')
  const [preview, setPreview] = useState<Preview | null>(null)
  const [draft, setDraft] = useState<Draft>({})
  const [quotedDraft, setQuotedDraft] = useState<Draft>({})
  const [weights, setWeights] = useState<Record<string, number> | null>(null)
  const [requestId, setRequestId] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const total = Object.values(draft).reduce((sum, value) => sum + Number(value), 0)
  const valid = Object.values(draft).every(value => value !== '' && Number(value) >= 0 && Number(value) <= 100)
    && Math.abs(total - 100) < .00005
  const changed = Object.keys(draft).some(symbol => draft[symbol] !== quotedDraft[symbol])

  async function previewAllocation(e: FormEvent, adjusted?: Draft) {
    e.preventDefault()
    setBusy(true)
    setError(null)
    try {
      const submitted = adjusted ? Object.fromEntries(
        Object.entries(adjusted).map(([symbol, value]) => [symbol, Number(value) / 100]),
      ) : null
      const result = await api<Preview>('/simulation/paper/preview', {
        body: { start, amount: Number(amount), weights: submitted },
      })
      const shown = adjusted ?? Object.fromEntries(result.recommendation.allocations.map(asset => [
        asset.ticker, String(Number((asset.weight * 100).toFixed(7))),
      ]))
      setDraft(shown)
      setQuotedDraft(shown)
      setWeights(submitted)
      setPreview(result)
      setRequestId(crypto.randomUUID().replaceAll('-', ''))
    } catch (error) { setError(error) }
    finally { setBusy(false) }
  }

  async function openPosition() {
    if (!preview || changed) return
    setBusy(true)
    setError(null)
    try {
      const position = await api<Simulation>('/simulation/paper/open', {
        body: { start, amount: Number(amount), months: Number(months), basis: preview.basis, weights, request_id: requestId },
      })
      onOpen(position)
    } catch (error) { setError(error) }
    finally { setBusy(false) }
  }

  return <section className="card padded stack">
    <SectionTitle title={t('Start a paper portfolio', '建立模拟持仓')}
      text={t('Choose a past date, make an allocation decision, then revisit the same holdings as the market unfolds.',
        '选择一个历史日期，做出配置决策，再回访同一笔持仓查看随行情更新的表现。')}
      action={<button className="button quiet" onClick={onClose} disabled={busy}>{t('Close setup', '关闭设置')}</button>} />
    <form className="stack" onSubmit={e => void previewAllocation(e)}>
      <div className="form-grid">
        <label>{t('Paper investment date', '模拟投资日期')}
          <input type="date" required max={market?.assets.VOO?.end} value={start} disabled={busy}
            onChange={e => { setStart(e.target.value); setPreview(null) }} />
        </label>
        <label>{t('Starting balance (USD)', '虚拟起始资金（美元）')}
          <input type="number" min={1} max={1e9} step="any" required value={amount} disabled={busy}
            onChange={e => { setAmount(e.target.value); setPreview(null) }} />
        </label>
        <label>{t('Holding period', '模拟持有周期')}
          <select value={months} disabled={busy} onChange={e => {
            setMonths(e.target.value)
            setRequestId(crypto.randomUUID().replaceAll('-', ''))
          }}>
            {[1, 3, 6, 12, 24].map(n => <option key={n} value={n}>{t(`${n} ${n === 1 ? 'month' : 'months'}`, `${n} 个月`)}</option>)}
          </select>
        </label>
      </div>
      {!preview && <div className="button-row">
        <button className="button primary" disabled={busy || !start || !market?.assets.VOO}>
          {busy ? t('Building recommendation…', '正在生成推荐…') : t('Get Historical Recommendation', '获取当时的推荐组合')}<ArrowRight size={16} />
        </button>
      </div>}
    </form>
    <ErrorNotice error={error} />
    {preview && <>
      <Notice>{t(
        `Market data through ${preview.portfolio.as_of}. The ${preview.execution} close sets the starting virtual positions.`,
        `组合只使用截至 ${preview.portfolio.as_of} 的行情。虚拟持仓按 ${preview.execution} 收盘价建立。`,
      )}</Notice>
      {profile?.risk && <p className="fine-print">{t('Risk profile', '风险画像')} · C{profile.risk.level} {profile.risk.name[lang]}</p>}
      <div className="stat-grid three">
        <Stat icon={Wallet} label={t('Starting balance', '起始资金')} value={money(Number(amount))}
          detail={profile?.investment?.target_amount ? t(
            `Goal: ${money(profile.investment.target_amount)}`, `目标金额 ${money(profile.investment.target_amount)}`,
          ) : undefined} />
        <Stat icon={ShieldCheck} label={t('Recommended annual volatility', '推荐组合年化波动率')}
          value={pct(preview.recommendation.volatility, false, 2)} />
        <Stat icon={ShieldCheck} label={t('Selected annual volatility', '所选组合年化波动率')}
          value={changed ? '—' : pct(preview.portfolio.volatility, false, 2)}
          detail={changed ? t('Recalculate to see the estimate', '重新计算后查看估算') :
            t(...compatibility[preview.portfolio.diagnostics.compatibility])} />
      </div>
      <form className="stack" onSubmit={e => void previewAllocation(e, draft)}>
        <SectionTitle title={t('Review or adjust the recommendation', '查看或调整推荐组合')}
          text={t(`Allocated: ${total.toFixed(2)}%`, `已配置 ${total.toFixed(2)}%`)} />
        <div className="table-wrap"><table>
          <thead><tr><th>{t('Asset', '资产')}</th><th>{t('Recommended', '推荐权重')}</th><th>{t('Your weight (%)', '你的权重（%）')}</th></tr></thead>
          <tbody>{preview.recommendation.allocations.map(asset => <tr key={asset.ticker}>
            <th scope="row">{asset.ticker}</th><td>{pct(asset.weight, false, 2)}</td>
            <td><label className="weight-number">
              <input type="number" aria-label={t(`${asset.ticker} paper weight`, `${asset.ticker} 模拟持仓权重`)}
                min={0} max={100} step="any" required value={draft[asset.ticker]} disabled={busy}
                onChange={e => setDraft({ ...draft, [asset.ticker]: e.target.value })} />
            </label></td>
          </tr>)}</tbody>
        </table></div>
        <div className="button-row">
          <button className="button secondary" disabled={busy || !valid || !changed}>{t('Recalculate Weights', '重新计算权重')}</button>
          <button type="button" className="button primary" onClick={() => void openPosition()} disabled={busy || !valid || changed}>
            {busy ? t('Working…', '处理中…') : t('Confirm Virtual Purchase', '确认虚拟建仓')}<ArrowRight size={16} />
          </button>
        </div>
      </form>
    </>}
  </section>
}
