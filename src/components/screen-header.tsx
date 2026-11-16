import type { ReactNode, Ref } from "react";

interface Props {
  id: string;
  title: string;
  /** Focused when the screen opens. */
  headingRef?: Ref<HTMLHeadingElement>;
  /** The way out (Back or Close): always top right, where a sheet puts its X. */
  children?: ReactNode;
  size?: "caption" | "reply";
}

/** One header for every profile screen: the title, and the way out in the same place as a sheet's close button. */
export function ScreenHeader({ id, title, headingRef, children, size = "caption" }: Props) {
  return (
    <div className="flex items-start justify-between gap-3">
      <h2 id={id} ref={headingRef} tabIndex={-1} className={`${size === "caption" ? "text-caption" : "text-reply"} min-w-0 font-bold text-balance outline-none`}>
        {title}
      </h2>
      {children && <div className="flex shrink-0 flex-wrap justify-end gap-3">{children}</div>}
    </div>
  );
}
