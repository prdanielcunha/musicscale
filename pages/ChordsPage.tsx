import { FavoriteSongsFilter } from "../components/songs/FavoriteSongControls";
import { useSongFavorites } from "../hooks/useSongFavorites";
import Modal from "../components/common/Modal";
import { resolveChordContentSourceKey, validateChordContentKeyConsistency } from "../utils/chordEngine";
import { getEffectiveKey } from "../utils/scaleSongSettings";
import React, { useState, useMemo, useEffect, useDeferredValue } from "react";
import { useTranslation } from "react-i18next";
import { useMusic } from "../contexts/MusicDataContext";
import { useModals } from "../contexts/ModalContext";
import { useAuth } from "../contexts/AuthContext";
import type { PopulatedSong, Tag } from "../types";
import { ChordsIcon } from "../components/icons/ChordsIcon";
import ChordsViewerModal from "../components/songs/ChordsViewerModal";
import ChordCard from "../components/chords/ChordCard";
import Button from "../components/common/Button";
import { XCircleIcon } from "../components/icons/XCircleIcon";
import { RepertoireSummary, RepertoireViews } from "../components/songs/RepertoireViews";
import MusicWorkspaceSkeleton from "../components/common/MusicWorkspaceSkeleton";
import { Search, SlidersHorizontal } from "lucide-react";
import { buildSearchIndex, searchSongs } from "../utils/searchEngine";

const formSelectClass = "input-base";
const PlusIcon: React.FC<React.SVGProps<SVGSVGElement>> = (props) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    className="h-5 w-5"
    viewBox="0 0 20 20"
    fill="currentColor"
    {...props}
  >
    <path
      fillRule="evenodd"
      d="M10 3a1 1 0 011 1v5h5a1 1 0 110 2h-5v5a1 1 0 11-2 0v-5H4a1 1 0 110-2h5V4a1 1 0 011-1z"
      clipRule="evenodd"
    />
  </svg>
);

const ChordsPage: React.FC = () => {
  const { t } = useTranslation();
  const { songs, tags, loading, error, refreshData } = useMusic();
  const { openAddChordModal, saveChord, isSubmitting, openPersistedChordKeyRepair } = useModals();
  const { permissions } = useAuth();
  const [songInModal, setSongInModal] = useState<PopulatedSong | null>(null);
  const [isKeyAuditOpen, setKeyAuditOpen] = useState(false);
  const keyAudit = useMemo(() => isKeyAuditOpen ? songs.flatMap(song => {
    const expected = resolveChordContentSourceKey(song.metadata)?.key || getEffectiveKey(song);
    const result = validateChordContentKeyConsistency(song.chords || '', expected);
    return result.status === 'MISMATCH' ? [{ song, expected, detected: result.detectedKey }] : [];
  }) : [], [songs, isKeyAuditOpen]);
  const [searchTerm, setSearchTerm] = useState("");
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const { ids: favoriteIds, enabled: favoritesEnabled } = useSongFavorites();
  const showFavorites = favoritesEnabled && favoritesOnly;
  const [keyFilter, setKeyFilter] = useState("all");
  const [tagFilterIds, setTagFilterIds] = useState<string[]>([]);
  const [sortBy, setSortBy] = useState("title");
  const deferredSearchTerm = useDeferredValue(searchTerm);
  const songSearchIndex = useMemo(() => buildSearchIndex(songs), [songs]);

  useEffect(() => {
    if (songInModal) {
      const updatedSong = songs.find((s) => s.id === songInModal.id);
      if (
        updatedSong &&
        (updatedSong.lastModifiedAt !== songInModal.lastModifiedAt ||
          updatedSong.chordsLastModifiedAt !== songInModal.chordsLastModifiedAt)
      ) {
        setSongInModal(updatedSong);
      }
    }
  }, [songs, songInModal]);

  const uniqueKeys = useMemo(() => {
    const keys = new Set(
      songs.filter((s) => !!s.chords || !!s.chordsUrl).map((s) => s.key),
    );
    return Array.from(keys).sort();
  }, [songs]);

  const selectedFilterTags = useMemo(() => {
    return tagFilterIds
      .map((id) => tags.find((t) => t.id === id))
      .filter(Boolean) as Tag[];
  }, [tagFilterIds, tags]);

  const availableFilterTags = useMemo(() => {
    return tags
      .filter((t) => !tagFilterIds.includes(t.id))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [tagFilterIds, tags]);

  const filteredAndSortedSongs = useMemo(() => {
    const isSearching = deferredSearchTerm.trim().length > 0;
    let processedSongs = (isSearching
      ? searchSongs<PopulatedSong>(songSearchIndex, deferredSearchTerm).map((match) => match.document.song)
      : songs
    )
      .filter((song) => !!song.chords || !!song.chordsUrl)
      .filter((song) => !showFavorites || favoriteIds.has(song.id))
      .filter((song) => keyFilter === "all" || song.key === keyFilter)
      .filter((song) => {
        if (tagFilterIds.length === 0) return true;
        return tagFilterIds.some((tagId) => song.tagIds.includes(tagId));
      });

    // During the default search experience, keep the relevance order from the
    // shared engine. Explicit alternate sorts still take precedence.
    if (isSearching && sortBy === "title") return processedSongs;

    switch (sortBy) {
      case "artist":
        processedSongs.sort((a, b) => a.artist.localeCompare(b.artist));
        break;
      case "newest":
        processedSongs.sort(
          (a, b) =>
            new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
        );
        break;
      case "title":
      default:
        processedSongs.sort((a, b) => a.title.localeCompare(b.title));
        break;
    }

    return processedSongs;
  }, [songs, songSearchIndex, deferredSearchTerm, keyFilter, tagFilterIds, sortBy, showFavorites, favoriteIds]);

  if (loading) return <MusicWorkspaceSkeleton />;
  if (error) {
    return (
      <div className="ms-panel border-red-400/[0.14] p-5 text-center text-sm font-medium text-red-300">
        {error}
      </div>
    );
  }

  const canAddChord = Boolean(
    permissions?.manageSongs ||
    permissions?.manageChords ||
    permissions?.['musicscale.chords.edit']
  );

  return (
    <div className="space-y-5 sm:space-y-6">
      <RepertoireViews />
      <FavoriteSongsFilter active={showFavorites} onChange={setFavoritesOnly} />
      <div className="flex justify-end">
        <Button variant="secondary" onClick={() => setKeyAuditOpen(true)}>{t('premiumV2.performance.auditKeys')}</Button>
      </div>
      <Modal isOpen={isKeyAuditOpen} onClose={() => setKeyAuditOpen(false)} title={t('premiumV2.performance.auditKeys')}>
        <p className="mb-4 text-sm text-slate-500 dark:text-slate-400">{t('premiumV2.performance.auditHint')}</p>
        {keyAudit.length === 0 ? <p>{t('premiumV2.performance.auditNoMismatch')}</p> : (
          <ul className="space-y-3">
            {keyAudit.map(({ song, expected, detected }) => (
              <li key={song.id} className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 p-3">
                <div className="min-w-0"><p className="font-semibold break-words">{song.title}</p><p className="text-sm text-slate-500">{t('premiumV2.performance.auditCandidate', { expected, detected })}</p></div>
                {(permissions?.manageSongs || permissions?.['musicscale.songs.edit']) && <Button size="sm" onClick={() => {
                  setKeyAuditOpen(false);
                  openPersistedChordKeyRepair(song, () => { void refreshData(); });
                }}>{t('premiumV2.performance.auditReview')}</Button>}
              </li>
            ))}
          </ul>
        )}
      </Modal>


      <section className="ms-panel relative overflow-hidden p-4 sm:p-5">
        <div className="pointer-events-none absolute inset-x-8 top-0 h-px bg-gradient-to-r from-transparent via-primary/45 to-transparent" />

        <div className="flex flex-col gap-4 xl:flex-row xl:items-end">
          <div className="min-w-0 flex-1">
            <label htmlFor="search" className="mb-2 flex items-center gap-2 text-[10px] font-bold uppercase tracking-[0.14em] text-white/38">
              <Search className="h-3.5 w-3.5 text-primary-light/75" aria-hidden="true" />
              {t('premiumV2.musicWorkspace.search')}
            </label>
            <div className="relative">
              <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-white/26" aria-hidden="true" />
              <input
                id="search"
                type="search"
                data-testid="chords-catalog-search"
                placeholder={t('premiumV2.musicWorkspace.searchPlaceholder')}
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="input-base min-h-[48px] w-full pl-11 pr-4 text-[14px]"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3 xl:w-[520px]">
            <div>
              <label htmlFor="keyFilter" className="mb-2 block text-[10px] font-bold uppercase tracking-[0.12em] text-white/32">
                {t('premiumV2.musicWorkspace.key')}
              </label>
              <select
                id="keyFilter"
                value={keyFilter}
                onChange={(e) => setKeyFilter(e.target.value)}
                className={`w-full ${formSelectClass}`}
              >
                <option value="all">{t('premiumV2.musicWorkspace.allKeys')}</option>
                {uniqueKeys.map((key) => (
                  <option key={key} value={key}>
                    {key}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label htmlFor="sortBy" className="mb-2 block text-[10px] font-bold uppercase tracking-[0.12em] text-white/32">
                {t('premiumV2.musicWorkspace.sortBy')}
              </label>
              <select
                id="sortBy"
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value)}
                className={`w-full ${formSelectClass}`}
              >
                <option value="title">{t('premiumV2.musicWorkspace.titleAz')}</option>
                <option value="artist">{t('premiumV2.musicWorkspace.artistAz')}</option>
                <option value="newest">{t('premiumV2.musicWorkspace.newest')}</option>
              </select>
            </div>

            <div className="col-span-2 sm:col-span-1">
              <label className="mb-2 flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-[0.12em] text-white/32">
                <SlidersHorizontal className="h-3 w-3" aria-hidden="true" />
                {t('premiumV2.musicWorkspace.tags')}
              </label>
              <select
                id="tag-filter-add"
                value=""
                onChange={(e) => {
                  const newId = e.target.value;
                  if (newId && !tagFilterIds.includes(newId)) {
                    setTagFilterIds((prev) => [...prev, newId]);
                  }
                }}
                className={`w-full ${formSelectClass}`}
                disabled={availableFilterTags.length === 0}
              >
                <option value="" disabled>
                  {availableFilterTags.length > 0
                    ? t('premiumV2.musicWorkspace.addTag')
                    : t('premiumV2.musicWorkspace.noTags')}
                </option>
                {availableFilterTags.map((tag) => (
                  <option key={tag.id} value={tag.id}>
                    {tag.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {canAddChord && (
            <Button
              onClick={openAddChordModal}
              leftIcon={<PlusIcon />}
              className="min-h-[48px] w-full xl:w-auto"
            >
              {t('premiumV2.musicWorkspace.addChord')}
            </Button>
          )}
        </div>

        {selectedFilterTags.length > 0 && (
          <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-white/[0.055] pt-4">
            {selectedFilterTags.map((tag) => (
              <div
                key={tag.id}
                className="flex min-h-11 items-center gap-1.5 rounded-full border border-primary/15 bg-primary/[0.07] px-3 text-[11px] font-semibold text-primary-light"
              >
                <span>{tag.name}</span>
                <button
                  type="button"
                  onClick={() => setTagFilterIds((prev) => prev.filter((id) => id !== tag.id))}
                  className="premium-interactive flex size-11 items-center justify-center rounded-full hover:bg-primary/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-400"
                  aria-label={t('premiumV2.musicWorkspace.removeTag', { name: tag.name })}
                >
                  <XCircleIcon className="h-4 w-4" />
                </button>
              </div>
            ))}
          </div>
        )}
      </section>

      {filteredAndSortedSongs.length > 0 ? (
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 sm:gap-4">
          {filteredAndSortedSongs.map((song) => (
            <ChordCard key={song.id} song={song} onClick={setSongInModal} />
          ))}
        </div>
      ) : (
        <div className="ms-panel relative overflow-hidden px-5 py-16 text-center sm:py-20">
          <div className="pointer-events-none absolute left-1/2 top-0 h-28 w-52 -translate-x-1/2 rounded-full bg-primary/[0.055] blur-3xl" />
          <span className="relative mx-auto flex h-14 w-14 items-center justify-center rounded-[17px] border border-white/[0.07] bg-white/[0.035] text-white/32">
            <ChordsIcon className="h-7 w-7" />
          </span>
          <h3 className="relative mt-4 text-lg font-semibold tracking-[-0.02em] text-white">
            {t(showFavorites ? 'songFavorites.empty' : 'premiumV2.musicWorkspace.noChordsTitle')}
          </h3>
          <p className="relative mx-auto mt-2 max-w-md text-[13px] leading-relaxed text-white/42">
            {t(showFavorites ? 'songFavorites.emptyHint' : 'premiumV2.musicWorkspace.noChordsDescription')}
          </p>
        </div>
      )}

      <RepertoireSummary songs={songs} mode="chords" />

      <ChordsViewerModal
        isOpen={!!songInModal}
        onClose={() => setSongInModal(null)}
        song={songInModal}
        onSave={saveChord}
        isSubmitting={isSubmitting}
        scaleContext={null}
        onNavigate={() => {}}
      />
    </div>
  );
};

export default ChordsPage;
