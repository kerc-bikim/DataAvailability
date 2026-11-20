import { useEffect, useRef, useState } from 'react'
import type { StationRow } from '../types.ts'
import { AvailabilityChart } from './AvailabilityChart.tsx'
import { GapPanel } from './GapPanel.tsx'

type ChartModalProps = {
  title: string
  rows: StationRow[]
  start: string
  end: string
  onHighlight: (station: string | null) => void
  onClose: () => void
}

export function ChartModal({ title, rows, start, end, onHighlight, onClose }: ChartModalProps) {
  const closeRef = useRef<HTMLButtonElement>(null)
  const [picked, setPicked] = useState<string | null>(null)
  const selectedRow = rows.find((row) => row.station === picked) ?? null

  function toggle(station: string) {
    const next = picked === station ? null : station
    setPicked(next)
    onHighlight(next)
  }

  useEffect(() => {
    const previous = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    closeRef.current?.focus()
    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', onKey)
    return () => {
      document.body.style.overflow = previous
      document.removeEventListener('keydown', onKey)
    }
  }, [onClose])

  return (
    <div className="modal">
      <div className="modal-backdrop" onClick={onClose} />
      <div className="modal-dialog modal-dialog-wide" role="dialog" aria-modal="true" aria-labelledby="availability-chart-title">
        <div className="modal-header">
          <h2 id="availability-chart-title">{title}</h2>
          <button ref={closeRef} type="button" className="modal-close" aria-label="닫기" onClick={onClose}>
            ×
          </button>
        </div>
        <div className="chart-container modal-chart">
          <AvailabilityChart rows={rows} start={start} end={end} onSelect={toggle} />
        </div>
        {selectedRow && <GapPanel row={selectedRow} onClose={() => toggle(selectedRow.station)} />}
      </div>
    </div>
  )
}
