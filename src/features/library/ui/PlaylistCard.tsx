import { Link } from "react-router-dom";
import { memo, useCallback, useState } from "react";
import { PlaylistFill, SparklesFill } from "@mingcute/react";
import DropdownMenu from "@/shared/ui/DropdownMenu";
import type { DropdownMenuItem } from "@/shared/ui/DropdownMenu";
import type { PlaylistVariant } from "../types";
import CoverImage from "@/features/covers/ui/CoverImage";

export interface PlaylistCardProps {
  title: string;
  author: string;
  imageUrl: string;
  coverUrls?: string[];
  variant?: PlaylistVariant;
  href?: string;
  onClick?: () => void;
  className?: string;
  menuItems?: DropdownMenuItem[];
  /** Shown instead of the default playlist icon when the card has no cover. */
  fallbackIcon?: React.ReactNode;
  /** Render the special Wavo Recap treatment (gradient border + badge). */
  recap?: boolean;
  recapBadge?: string;
  recapPalette?: [string, string, string];
}

function CoverCollage({ urls, title }: { urls: string[]; title: string }) {
  const count = Math.min(urls.length, 4);

  if (count === 1) {
    return (
      <CoverImage
        src={urls[0]}
        alt={title}
        fill
        sizes="(max-width: 768px) 50vw, (max-width: 1200px) 25vw, 16vw"
        className="object-cover transition-all duration-300 group-hover:brightness-[1.15]"
        draggable={false}
        unoptimized
      />
    );
  }

  const cells = urls.slice(0, count);

  return (
    <div className="absolute inset-0 grid grid-cols-2 gap-[1.5px] bg-border-alpha-8">
      {cells.map((url, i) => {
        const spanFull = count === 3 && i === 0;
        return (
          <div
            key={i}
            className={`relative overflow-hidden${spanFull ? " row-span-2" : ""}`}
          >
            <CoverImage
              src={url}
              alt={`${title} cover ${i + 1}`}
              fill
              sizes="(max-width: 768px) 25vw, 12vw"
              className="object-cover transition-all duration-300 group-hover:brightness-[1.15]"
              draggable={false}
              unoptimized
            />
          </div>
        );
      })}
    </div>
  );
}

function PlaylistCard({
  title,
  author,
  imageUrl,
  coverUrls,
  variant = "playlist",
  href,
  onClick,
  className = "",
  menuItems,
  fallbackIcon,
  recap = false,
  recapBadge,
  recapPalette,
}: PlaylistCardProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuPosition, setMenuPosition] = useState<{
    x: number;
    y: number;
  } | null>(null);

  const [recapFrom, recapVia, recapTo] = recapPalette ?? [
    "#ff2d6f",
    "#8b5cf6",
    "#22d3ee",
  ];
  const recapGradient = `linear-gradient(135deg, ${recapFrom}, ${recapVia} 50%, ${recapTo})`;

  const effectiveUrls =
    coverUrls && coverUrls.length > 0
      ? coverUrls
      : imageUrl
        ? [imageUrl]
        : [];
  const hasCollage = effectiveUrls.length >= 2;

  const handleContextMenu = useCallback(
    (e: React.MouseEvent) => {
      if (!menuItems || menuItems.length === 0) return;
      e.preventDefault();
      e.stopPropagation();
      setMenuPosition({ x: e.clientX, y: e.clientY });
      setMenuOpen(true);
    },
    [menuItems],
  );

  const handleMenuOpenChange = useCallback((isOpen: boolean) => {
    setMenuOpen(isOpen);
    if (!isOpen) setMenuPosition(null);
  }, []);

  const cover = (
    <div
      className={`relative aspect-square w-full overflow-hidden ${
        recap ? "" : "bg-border-alpha-14"
      } ${
        variant === "artist" ? "rounded-full" : "rounded-md"
      } flex items-center justify-center`}
      style={
        recap && effectiveUrls.length === 0
          ? { background: recapGradient }
          : undefined
      }
    >
      {effectiveUrls.length > 0 ? (
        hasCollage ? (
          <CoverCollage urls={effectiveUrls} title={title} />
        ) : (
          <CoverImage
            src={effectiveUrls[0]}
            alt={title}
            fill
            sizes="(max-width: 768px) 50vw, (max-width: 1200px) 25vw, 16vw"
            className="object-cover transition-all duration-300 group-hover:brightness-[1.15]"
            draggable={false}
            unoptimized
          />
        )
      ) : (
        <div className="absolute inset-0 flex items-center justify-center">
          {fallbackIcon ??
            (recap ? (
              <SparklesFill size={32} className="text-white/85" />
            ) : (
              <PlaylistFill
                size={32}
                color="var(--color-border-alpha-33)"
                className="text-border-alpha-33"
              />
            ))}
        </div>
      )}
      {recap && (
        <span className="absolute left-2 top-2 z-10 inline-flex items-center gap-1 rounded-full bg-black/55 px-2 py-[3px] text-[9px] font-bold uppercase tracking-[0.14em] text-white backdrop-blur-md">
          <SparklesFill size={10} />
          {recapBadge ?? "Recap"}
        </span>
      )}
    </div>
  );

  const coverNode = recap ? (
    <div
      className={`${
        variant === "artist" ? "rounded-full" : "rounded-[10px]"
      } p-[2px] shadow-[0_16px_40px_-20px_rgba(0,0,0,0.7)]`}
      style={{ background: recapGradient }}
    >
      {cover}
    </div>
  ) : (
    cover
  );

  const cardContent = (
    <>
      {coverNode}
      <div
        className={`flex flex-col ${
          variant === "artist" ? "items-center text-center" : ""
        }`}
      >
        <span className="truncate text-[14px] font-[500] text-text-primary">
          {recap && (
            <SparklesFill
              size={12}
              className="mr-1 inline-block align-[-1px] text-text-secondary"
            />
          )}
          {title}
        </span>
        <span className="truncate text-[13px] text-text-tertiary">
          {author}
        </span>
      </div>
    </>
  );

  const menu =
    menuItems && menuItems.length > 0 ? (
      <DropdownMenu
        trigger={<span />}
        items={menuItems}
        open={menuOpen}
        onOpenChange={handleMenuOpenChange}
        position={menuPosition}
      />
    ) : null;

  if (href) {
    return (
      <div onContextMenu={handleContextMenu}>
        <Link
          to={href}
          className={`group flex flex-col gap-[8px] no-underline ${className}`}
          draggable={false}
          onDragStart={(e) => e.preventDefault()}
        >
          {cardContent}
        </Link>
        {menu}
      </div>
    );
  }

  if (onClick) {
    return (
      <div onContextMenu={handleContextMenu}>
        <button
          type="button"
          onClick={onClick}
          className={`group flex flex-col gap-[8px] text-left border-0 bg-transparent p-0 w-full cursor-pointer transition-transform active:scale-[0.98] ${className}`}
          draggable={false}
          onDragStart={(e) => e.preventDefault()}
        >
          {cardContent}
        </button>
        {menu}
      </div>
    );
  }

  return (
    <div onContextMenu={handleContextMenu}>
      <div
        className={`group flex flex-col gap-[8px] ${className}`}
        draggable={false}
        onDragStart={(e) => e.preventDefault()}
      >
        {cardContent}
      </div>
      {menu}
    </div>
  );
}

export default memo(PlaylistCard);
