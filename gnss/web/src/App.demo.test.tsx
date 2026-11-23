import { fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import App from './App.tsx'
import { currentQuarter } from './time.ts'

describe('demo mode', () => {
  afterEach(() => {
    window.history.replaceState(null, '', '/')
    vi.unstubAllGlobals()
  })

  it('opens the sample chart in the reference range-bar modal without calling the API', async () => {
    window.history.replaceState(null, '', '/?demo=1')
    const fetchMock = vi.fn(() => new Promise(() => {}))
    vi.stubGlobal('fetch', fetchMock)
    render(<App />)
    expect(document.querySelector('.availability-range')).toBeNull()
    expect(screen.getAllByRole('button', { name: '엑셀 다운로드' }).length).toBeGreaterThan(0)
    expect(screen.getByRole('button', { name: '공백 다운로드' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '관측소별 차트' }))
    const dialog = screen.getByRole('dialog', { name: /관측소별 수신율/ })
    expect(dialog.textContent).toContain('범례')
    expect(dialog.textContent).toContain('Y축 최소')
    expect(dialog.textContent).toContain('데이터 레이블')
    expect(dialog.textContent).toContain('이미지 저장')
    const chart = await screen.findByRole('application')
    expect(chart.getAttribute('aria-label') ?? '').not.toContain('완전, 부분, Gap')
    const urls = fetchMock.mock.calls.map((call) => String((call as readonly unknown[])[0]))
    expect(urls.every((url) => url.includes('/api/gnss/station-groups'))).toBe(true)
    expect(screen.queryByRole('tab', { name: '구간 막대' })).toBeNull()
    expect(screen.queryByRole('tab', { name: '최초~최종' })).toBeNull()

    fireEvent.click(dialog.querySelector('.modal-close') as HTMLButtonElement)
    expect(screen.queryByRole('dialog')).toBeNull()
    fireEvent.click(screen.getAllByRole('button', { name: '100.00' })[0] as HTMLButtonElement)
    expect(screen.getByRole('dialog', { name: 'HDBG · 10월 가용성' })).toBeTruthy()
  })

  it('selects year 2026 and quarter 4 without start, end, or 24-hour controls', () => {
    window.history.replaceState(null, '', '/?demo=1')
    const fetchMock = vi.fn(() => new Promise(() => {}))
    vi.stubGlobal('fetch', fetchMock)
    render(<App />)

    expect(screen.getByRole('option', { name: 'Q1 (1–3월)' })).toBeTruthy()
    expect(screen.getByRole('option', { name: 'Q4 (10–12월)' })).toBeTruthy()
    expect(screen.getByRole('option', { name: '전체 (1–12월)' })).toBeTruthy()
    expect(screen.queryByRole('option', { name: '선택' })).toBeNull()
    fireEvent.change(screen.getByLabelText('연도'), { target: { value: '2026' } })
    fireEvent.change(screen.getByLabelText('기간'), { target: { value: '4' } })
    expect((screen.getByLabelText('연도') as HTMLSelectElement).value).toBe('2026')
    expect((screen.getByLabelText('기간') as HTMLSelectElement).value).toBe('4')
    fireEvent.change(screen.getByLabelText('기간'), { target: { value: 'all' } })
    expect((screen.getByLabelText('기간') as HTMLSelectElement).value).toBe('all')
    fireEvent.change(screen.getByLabelText('기간'), { target: { value: '4' } })
    expect(screen.queryByLabelText('시작 (UTC)')).toBeNull()
    expect(screen.queryByLabelText('종료 (UTC)')).toBeNull()
    expect(screen.queryByRole('button', { name: '24시간' })).toBeNull()
    expect(screen.queryByRole('button', { name: '7일' })).toBeNull()
    expect(screen.queryByRole('button', { name: '30일' })).toBeNull()
    const urls = fetchMock.mock.calls.map((call) => String((call as readonly unknown[])[0]))
    expect(urls.every((url) => url.includes('/api/gnss/station-groups'))).toBe(true)
    expect(screen.queryByRole('tablist', { name: '표시' })).toBeNull()
  })

  it('opens on the UTC quarter that contains today', () => {
    window.history.replaceState(null, '', '/')
    vi.stubGlobal('fetch', vi.fn(() => new Promise(() => {})))
    render(<App />)
    const current = currentQuarter()
    expect((screen.getByLabelText('연도') as HTMLSelectElement).value).toBe(String(current.year))
    expect((screen.getByLabelText('기간') as HTMLSelectElement).value).toBe(String(current.quarter))
    const empty = screen.getByRole('status')
    expect(empty.textContent).toContain('분기 수신율 결과가 여기에 표시됩니다')
    expect(empty.textContent).toContain('수신율 조회')
    expect(empty.textContent).toContain('그룹 설정')
  })
})
