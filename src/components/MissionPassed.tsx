/** The big "Mission passed" banner shown for a moment after a mission is completed, over a blurred, dimmed map. */
export function MissionPassed({ title }: { title: string }) {
  return (
    <div className="passed" role="status">
      <div className="passed-text">
        <p className="passed-big cap">Mission passed</p>
        <p className="passed-title cap">{title}</p>
      </div>
    </div>
  );
}
