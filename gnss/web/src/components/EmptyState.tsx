export function EmptyState({ onOpenGroups }: { onOpenGroups: () => void }) {
  return (
    <div className="empty-state" role="status">
      <p className="empty-title">분기 수신율 결과가 여기에 표시됩니다</p>
      <p className="empty-desc">
        연·분기와 조회할 그룹을 선택한 뒤 <strong>수신율 조회</strong>를 누르세요. 그룹이 없으면{' '}
        <button type="button" className="inline-link" onClick={onOpenGroups}>
          그룹 설정
        </button>{' '}
        탭에서 먼저 등록하세요.
      </p>
    </div>
  )
}
