import { ArrowRight, BadgeCheck, FlaskConical, Scale, ShieldCheck, TrendingUp } from 'lucide-react'
import { type FormEvent, useEffect, useRef, useState } from 'react'
import { api } from './api'
import { BacktestChart, Donut } from './charts'
import { money, number, pct } from './i18n'
import { useFin } from './state'
import type { Allocation, Backtest } from './types'
import { Empty, ErrorNotice, Notice, PageTitle, Pill, SectionTitle, Stat } from './ui'

function defaultStart(end: string | null | undefined, earliest: string | undefined) {
  if (!end || !earliest) return ''
  const date = new Date(end + 'T00:00:00Z')
  date.setUTCFullYear(date.getUTCFullYear() - 8)
  const preferred = date.toISOString().slice(0, 10)
  return preferred < earliest ? earliest : preferred
}

export function Validation() {
  const { t, profile, market } = useFin()
  const [level, setLevel] = useState(String(profile?.risk?.level ?? 3))
  const [editedStart, setStart] = useState<string | null>(null)
  const [editedEnd, setEnd] = useState<string | null>(null)
  const [train, setTrain] = useState('3')
  const [rebalance, setRebalance] = useState('6')
  const [cost, setCost] = useState('10')
  const [result, setResult] = useState<Backtest | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<unknown>(null)
  const started = useRef(false)
  const earliest = market?.backtest_starts?.[train]
  const start = editedStart ?? defaultStart(market?.end, earliest)
  const end = editedEnd ?? market?.end ?? ''

  useEffect(() => {
    if (!market?.end || !earliest || started.current) return
    started.current = true
    void execute()
  }, [market?.end, earliest])

  async function execute() {
    setBusy(true); setError(null); setResult(null)
    try {
      const body = {
        risk_level: Number(level),
        start: start || null,
        end: end || null,
        train_years: Number(train),
        rebalance_months: Number(rebalance),
        cost_bps: Number(cost),
      }
      setResult(await api<Backtest>('/backtest/run', { body }))
    } catch (error) { setError(error) }
    finally { setBusy(false) }
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    void execute()
  }

  function changeTrainingWindow(value: string) {
    setTrain(value)
    const minimum = market?.backtest_starts?.[value]
    if (minimum && editedStart && editedStart < minimum) setStart(minimum)
  }

  const allocations: Allocation[] = result ? Object.entries(result.latest.weights)
    .sort((a, b) => b[1] - a[1])
    .map(([ticker, weight]) => ({
      ticker, name: ticker, category: '', description: { en: '', zh: '' },
      weight, amount: result.initial * weight,
    })) : []
  const s = result?.metrics.strategy
  const latestHoldings = result?.rebalances.slice(-8).reverse() ?? []

  return <>
    <PageTitle eyebrow={t('HISTORICAL VALIDATION', '历史验证')} title={t('Out-of-Sample Validation', '样本外策略验证')} />
    <ErrorNotice error={error} />
    {!market?.end ? <Empty icon={FlaskConical} title={t('Market cache is not ready', '行情缓存尚未就绪')} text={t('Start the local service so FinPilot can load its ETF history.', '请启动本地服务，让 FinPilot 加载 ETF 历史数据。')} /> : <>
      <section className="card padded">
        <SectionTitle title={t('Set the walk-forward test', '设置滚动回测')}
          text={t('Each rebalance fits on a full training window before the trade date. The test ends within the shared market data coverage.', '每次调仓使用交易日前完整的训练窗口。测试结束日以行情共同覆盖日期为限。')} />
        <form className="stack" onSubmit={submit}>
          <div className="form-grid">
            <label>{t('Risk band', '风险等级')}<select value={level} onChange={e => setLevel(e.target.value)}>
              {[1, 2, 3, 4, 5].map(value => <option key={value} value={value}>C{value}</option>)}
            </select></label>
            <label>{t('Test start', '测试开始日')}<input type="date" required value={start} min={earliest} max={market.end} onChange={e => setStart(e.target.value)} /></label>
            <label>{t('Test end', '测试结束日')}<input type="date" value={end} min={start || earliest} max={market.end} onChange={e => setEnd(e.target.value)} /></label>
            <label>{t('Training window', '训练窗口')}<select value={train} onChange={e => changeTrainingWindow(e.target.value)}>
              {[2, 3, 5].map(value => <option key={value} value={value} disabled={!market.backtest_starts?.[value]}>{t(value + ' years', value + ' 年')}</option>)}
            </select></label>
            <label>{t('Rebalance every', '调仓频率')}<select value={rebalance} onChange={e => setRebalance(e.target.value)}>
              {[3, 6, 12].map(value => <option key={value} value={value}>{t(value + ' months', value + ' 个月')}</option>)}
            </select></label>
            <label>{t('Trading cost (bps)', '交易成本（基点）')}<input type="number" min={0} max={200} step={1} value={cost} onChange={e => setCost(e.target.value)} /></label>
          </div>
          <Notice>{t('The strategy and 60/40 benchmark pay the same cost rate at entry and each rebalance. Buy-and-hold VOO is shown before trading costs. All three share the same test dates.', '策略和 60/40 基准在建仓和调仓时按相同费率扣费。买入持有的 VOO 采用未扣交易成本的收益。三组使用相同测试日期。')}</Notice>
          <div className="button-row"><button className="button primary" type="submit" disabled={busy || !earliest}>
            {busy ? t('Running walk-forward test…', '正在运行滚动回测…') : t('Run Validation', '运行验证')}<ArrowRight size={16} />
          </button></div>
        </form>
      </section>

      {result && s && <>
        <div className="stat-grid four">
          <Stat icon={TrendingUp} label={t('Annualized return', '年化收益率')} value={pct(s.annualized_return, true, 2)} trend={s.annualized_return} detail={t(result.coverage.rebalances + ' rebalances · ' + result.coverage.assets + ' holdings at the last fit', result.coverage.rebalances + ' 次调仓 · 最近一次拟合持有 ' + result.coverage.assets + ' 项资产')} />
          <Stat icon={ShieldCheck} label={t('Maximum drawdown', '最大回撤')} value={pct(s.max_drawdown)} detail={t('Peak-to-trough in the test window', '测试窗口内的峰谷跌幅')} />
          <Stat icon={Scale} label={t('Sharpe ratio', '夏普比率')} value={number(s.sharpe)} detail={t('Zero risk-free rate, daily returns', '无风险利率设为零，按日收益计算')} />
          <Stat icon={BadgeCheck} label={t('Annualized excess vs VOO', '相对 VOO 的年化超额')} value={pct(s.excess_vs_voo, true, 2)} trend={s.excess_vs_voo} detail={t('Risk-controlled strategy vs 100% US equity', '风险受控策略对比 100% 美股')} />
        </div>

        <section className="card padded">
          <SectionTitle title={t('Growth of the test portfolio', '测试组合净值增长')}
            text={t(result.start + ' to ' + result.end + ' · $' + result.initial.toLocaleString() + ' initial · ' + pct(s.total_return, true, 2) + ' total return', result.start + ' 至 ' + result.end + ' · 初始 $' + result.initial.toLocaleString() + ' · 累计收益 ' + pct(s.total_return, true, 2))}
            action={<Pill variant={s.excess_vs_voo >= 0 ? 'green' : 'gold'}>{t('Out-of-sample', '样本外')}</Pill>} />
          <BacktestChart data={result.curve} />
          <div className="mini-stats risk-stats">
            <div><small>{t('Strategy total return', '策略累计收益')}</small><strong>{pct(s.total_return, true, 2)}</strong></div>
            <div><small>{t('VOO total return', 'VOO 累计收益')}</small><strong>{pct(result.metrics.voo.total_return, true, 2)}</strong></div>
            <div><small>{t('60/40 total return', '60/40 累计收益')}</small><strong>{pct(result.metrics.balanced.total_return, true, 2)}</strong></div>
            <div><small>{t('Strategy volatility', '策略波动率')}</small><strong>{pct(s.volatility)}</strong></div>
            <div><small>{t('Strategy max drawdown', '策略最大回撤')}</small><strong>{pct(s.max_drawdown)}</strong></div>
            <div><small>{t('Final value', '期末价值')}</small><strong>{money(result.initial * s.wealth_multiple)}</strong></div>
          </div>
        </section>

        <div className="split-grid">
          <section className="card padded">
            <SectionTitle title={t('Latest validated allocation', '最近一次验证配置')} text={t(`Training returns ${result.latest.training_start} to ${result.latest.cutoff} · ${result.latest.training_observations} observations · Applied from ${result.latest.date}`, `训练收益 ${result.latest.training_start} 至 ${result.latest.cutoff} · ${result.latest.training_observations} 个日收益样本 · 自 ${result.latest.date} 起应用`)} />
            <Donut allocations={allocations} compact />
          </section>
          <section className="card padded">
            <SectionTitle title={t('Risk and return comparison', '风险收益对比')} text={t('All figures are calculated on the same out-of-sample window.', '所有指标均在同一个样本外窗口计算。')} />
            <div className="table-wrap"><table><thead><tr><th>{t('Metric', '指标')}</th><th>{t('Strategy', '策略')}</th><th>VOO</th><th>60/40</th></tr></thead>
              <tbody>
                <tr><td>{t('Annualized return', '年化收益')}</td><td>{pct(s.annualized_return, true, 2)}</td><td>{pct(result.metrics.voo.annualized_return, true, 2)}</td><td>{pct(result.metrics.balanced.annualized_return, true, 2)}</td></tr>
                <tr><td>{t('Volatility', '波动率')}</td><td>{pct(s.volatility)}</td><td>{pct(result.metrics.voo.volatility)}</td><td>{pct(result.metrics.balanced.volatility)}</td></tr>
                <tr><td>{t('Sharpe', '夏普')}</td><td>{number(s.sharpe)}</td><td>{number(result.metrics.voo.sharpe)}</td><td>{number(result.metrics.balanced.sharpe)}</td></tr>
                <tr><td>{t('Max drawdown', '最大回撤')}</td><td>{pct(s.max_drawdown)}</td><td>{pct(result.metrics.voo.max_drawdown)}</td><td>{pct(result.metrics.balanced.max_drawdown)}</td></tr>
                <tr><td>{t('Wealth multiple', '财富倍数')}</td><td>{number(s.wealth_multiple, 2)}x</td><td>{number(result.metrics.voo.wealth_multiple, 2)}x</td><td>{number(result.metrics.balanced.wealth_multiple, 2)}x</td></tr>
              </tbody></table></div>
          </section>
        </div>

        <section className="card padded">
          <SectionTitle title={t('Calendar-year returns', '分年度收益')} text={t('Returns use the previous year-end or starting capital at the beginning of the test. The first or last year may be partial.', '年度收益以上年末净值为基数，首年以测试初始资金为基数。首尾年份可能只包含部分交易日。')} />
          <div className="table-wrap"><table><thead><tr><th>{t('Year', '年份')}</th><th>{t('Strategy', '策略')}</th><th>VOO</th><th>60/40</th></tr></thead>
            <tbody>{result.yearly.map(row => <tr key={row.year}><td><b>{row.year}</b></td>
              <td className={row.strategy != null && row.strategy < 0 ? 'negative' : 'positive'}>{pct(row.strategy, true, 2)}</td>
              <td className={row.voo != null && row.voo < 0 ? 'negative' : 'positive'}>{pct(row.voo, true, 2)}</td>
              <td className={row.balanced != null && row.balanced < 0 ? 'negative' : 'positive'}>{pct(row.balanced, true, 2)}</td></tr>)}</tbody></table></div>
        </section>

        <section className="card padded">
          <SectionTitle title={t('Rebalance history', '调仓历史')} text={t('Turnover is charged at the stated cost before positions are reset.', '调仓前按设定成本扣除换手费用，再重置持仓。')} />
          <div className="table-wrap"><table><thead><tr><th>{t('Rebalance', '调仓日')}</th><th>{t('Training return dates', '训练收益区间')}</th><th>{t('Daily samples', '日收益样本数')}</th><th>{t('Turnover', '换手率')}</th><th>{t('Top weights', '主要权重')}</th><th>{t('Assets', '资产数')}</th></tr></thead>
            <tbody>{latestHoldings.map(row => <tr key={row.date}><td>{row.date}</td><td>{row.training_start} – {row.cutoff}</td><td>{row.training_observations}</td><td>{pct(row.turnover, false, 1)}</td>
              <td>{row.top.map(item => item.ticker + ' ' + pct(item.weight)).join(' · ')}</td><td>{row.holdings}</td></tr>)}</tbody></table></div>
          <p className="fine-print">{t('Each fit uses only assets with a complete training window. The test stops if a held asset has a missing price.', '每次拟合只使用具有完整训练窗口的资产。测试期间持有资产若缺少价格，回测会停止。')}</p>
        </section>

      </>}
    </>}
  </>
}
