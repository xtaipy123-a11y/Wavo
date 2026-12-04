import { useEffect, useRef } from "react";
import { useTranslation } from "@/languages";
import { usePlayerState } from "@/features/player/hooks/usePlayerState";
import { playerEngine } from "@/features/player/engine/playerEngine";
import {
  useIsTrackLiked,
  useLikeTrack,
  useUnlikeTrack,
} from "@/features/library/hooks";

/**
 * Mirrors playback into the native Windows taskbar thumbnail toolbar and
 * forwards its prev / play-pause / next / like buttons back into the player.
 * On other platforms the preload bridge is absent and this is a no-op.
 */
export function useTaskbarControls(): void {
  const { t } = useTranslation();
  const player = usePlayerState();
  const track = player.currentTrack;
  const isLiked = useIsTrackLiked(track?.id);
  const { mutate: like } = useLikeTrack();
  const { mutate: unlike } = useUnlikeTrack();
  const togglingLike = useRef(false);

  // Only push when something the toolbar renders actually changed. Position
  // ticks re-render the hook but keep these dependencies stable.
  useEffect(() => {
    window.wavoElectron?.taskbarUpdatePlayback?.({
      hasTrack: Boolean(track),
      isPlaying: player.status === "playing",
      isLiked,
      labels: {
        prev: t("settings.shortcuts.prev_track"),
        play: t("settings.shortcuts.play_pause"),
        pause: t("settings.shortcuts.play_pause"),
        next: t("settings.shortcuts.next_track"),
        like: t("common.add_to_favorites"),
        unlike: t("common.remove_from_favorites"),
      },
    });
  }, [track, isLiked, player.status, t]);

  useEffect(() => {
    const cleanup = window.wavoElectron?.onTaskbarAction?.((action) => {
      switch (action.type) {
        case "prev":
          void playerEngine.skipPrevious();
          break;
        case "next":
          void playerEngine.skipNext();
          break;
        case "toggle":
          void playerEngine.togglePlayPause();
          break;
        case "like":
          if (!track || togglingLike.current) break;
          togglingLike.current = true;
          if (isLiked) {
            unlike(track.id, {
              onSettled: () => {
                togglingLike.current = false;
              },
            });
          } else {
            like(track.id, {
              onSettled: () => {
                togglingLike.current = false;
              },
            });
          }
          break;
      }
    });
    return cleanup;
  }, [track, isLiked, like, unlike]);
}
