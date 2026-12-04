import { Routes, Route, Navigate } from "react-router-dom";
import HomePage from "@/features/home/ui/HomePage";
import LibraryPage from "@/features/library/ui/LibraryPage";
import PlaylistPage from "@/features/library/ui/PlaylistPage";
import ArtistPage from "@/features/artist/ui/ArtistPage";
import CollectionPage from "@/features/collection/ui/CollectionPage";
import LoginPage from "@/features/auth/ui/LoginPage";
import PlayerPage from "@/features/player/ui/FullscreenPlayer";
import FriendsPage from "@/features/social/FriendsPage";
import DownloadsPage from "@/features/downloads/DownloadsPage";
import UploadsPage from "@/features/uploads/UploadsPage";
import RecapPage from "@/features/recap/ui/RecapPage";
import RecapPlaylistPage from "@/features/recap/ui/RecapPlaylistPage";

export function AppRoutes() {
  return (
    <Routes>
      <Route path="/" element={<HomePage />} />
      <Route path="/library" element={<LibraryPage />} />
      <Route path="/library/playlist" element={<PlaylistPage />} />
      <Route path="/friends" element={<FriendsPage />} />
      <Route path="/downloads" element={<DownloadsPage />} />
      <Route path="/uploads" element={<UploadsPage />} />
      <Route path="/artist" element={<ArtistPage />} />
      <Route path="/collection" element={<CollectionPage />} />
      <Route path="/login" element={<LoginPage />} />
      <Route path="/settings" element={<Navigate to="/" replace />} />
      <Route path="/player" element={<PlayerPage />} />
      <Route path="/recap" element={<RecapPage />} />
      <Route path="/recap/playlist" element={<RecapPlaylistPage />} />
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
