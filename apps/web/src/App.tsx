import { FormEvent, useEffect, useMemo, useRef, useState } from 'react';

import {
  adjacentScales,
  canUseSpreadLayout,
  formatVisiblePageLabel,
  getNextPage,
  getPreviousPage,
  resolveSpreadPages,
  zoomModeToScale,
  type ZoomMode
} from './lib/viewer';

interface LibraryBook {
  bookId: string;
  subject: string;
  title: string;
  pageCount: number;
}

interface LibraryResponse {
  scannedAt: string;
  totalBooks: number;
  subjects: Array<{
    name: string;
    books: LibraryBook[];
  }>;
}

interface BookManifest {
  bookId: string;
  subject: string;
  title: string;
  pageCount: number;
  pageWidthPts: number;
  pageHeightPts: number;
  supportedScales: Array<1 | 1.5 | 2>;
  textLayerAvailable: boolean;
}

interface TextBlock {
  text: string;
  leftPct: number;
  topPct: number;
  widthPct: number;
  heightPct: number;
}

interface TextLayerPage {
  page: number;
  widthPts: number;
  heightPts: number;
  plainText: string;
  blocks: TextBlock[];
}

interface SearchResponse {
  query: string;
  total: number;
  results: Array<{
    page: number;
    matches: number;
    snippet: string;
  }>;
}

type ViewMode = 'single' | 'spread';

const INITIAL_BOOK_ID = new URLSearchParams(window.location.search).get('book') ?? '';
const INITIAL_PAGE = Number(new URLSearchParams(window.location.search).get('page') ?? '1');

export function App() {
  const [library, setLibrary] = useState<LibraryResponse | null>(null);
  const [currentBookId, setCurrentBookId] = useState(INITIAL_BOOK_ID);
  const [manifest, setManifest] = useState<BookManifest | null>(null);
  const [currentPage, setCurrentPage] = useState(Number.isFinite(INITIAL_PAGE) && INITIAL_PAGE > 0 ? INITIAL_PAGE : 1);
  const [viewMode, setViewMode] = useState<ViewMode>('single');
  const [zoomMode, setZoomMode] = useState<ZoomMode>('fit-width');
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [searchDraft, setSearchDraft] = useState('');
  const [searchResults, setSearchResults] = useState<SearchResponse | null>(null);
  const [isSearching, setIsSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [blockedPrint, setBlockedPrint] = useState(false);
  const [pageInput, setPageInput] = useState(String(currentPage));
  const [viewportWidth, setViewportWidth] = useState(window.innerWidth);
  const [pageLayers, setPageLayers] = useState<Record<number, TextLayerPage>>({});
  const pageLayerCache = useRef(new Map<string, TextLayerPage>());

  const canUseSpread = canUseSpreadLayout(viewportWidth);
  const useSpread = viewMode === 'spread' && canUseSpread;
  const requestedScale = zoomModeToScale(zoomMode);
  const visiblePages = useMemo(() => {
    if (!manifest) {
      return [];
    }
    return resolveSpreadPages(currentPage, manifest.pageCount, useSpread);
  }, [currentPage, manifest, useSpread]);

  useEffect(() => {
    const handleResize = () => {
      setViewportWidth(window.innerWidth);
    };

    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);

  useEffect(() => {
    const handleBeforePrint = () => setBlockedPrint(true);
    const handleKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'p') {
        event.preventDefault();
        setBlockedPrint(true);
        return;
      }

      if (!manifest) {
        return;
      }

      if (event.target instanceof HTMLElement && ['INPUT', 'TEXTAREA'].includes(event.target.tagName)) {
        return;
      }

      if (event.key === 'ArrowLeft') {
        setCurrentPage((page) => getPreviousPage(page, manifest.pageCount, useSpread));
      }
      if (event.key === 'ArrowRight') {
        setCurrentPage((page) => getNextPage(page, manifest.pageCount, useSpread));
      }
    };

    const originalPrint = window.print.bind(window);
    window.print = () => {
      setBlockedPrint(true);
    };

    window.addEventListener('keydown', handleKeyDown);
    window.addEventListener('beforeprint', handleBeforePrint);

    return () => {
      window.print = originalPrint;
      window.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('beforeprint', handleBeforePrint);
    };
  }, [manifest, useSpread]);

  useEffect(() => {
    let ignore = false;

    async function loadLibrary() {
      try {
        const response = await apiFetch('/api/library');
        if (!response.ok) {
          throw new Error('도서관 목록을 불러오지 못했습니다.');
        }

        const data = (await response.json()) as LibraryResponse;
        if (ignore) {
          return;
        }

        setLibrary(data);
        if (!currentBookId) {
          const firstBook = data.subjects[0]?.books[0];
          if (firstBook) {
            setCurrentBookId(firstBook.bookId);
          }
        }
      } catch (error) {
        setErrorMessage(error instanceof Error ? error.message : '도서관 목록을 불러오지 못했습니다.');
      }
    }

    void loadLibrary();
    return () => {
      ignore = true;
    };
  }, []);

  useEffect(() => {
    if (!library || !library.subjects.length) {
      return;
    }

    const knownBookIds = new Set(library.subjects.flatMap((subject) => subject.books.map((book) => book.bookId)));
    if (!currentBookId || !knownBookIds.has(currentBookId)) {
      const firstBook = library.subjects[0]?.books[0];
      if (firstBook) {
        setCurrentBookId(firstBook.bookId);
      }
    }
  }, [currentBookId, library]);

  useEffect(() => {
    if (!currentBookId) {
      return;
    }

    let ignore = false;

    async function loadManifest() {
      try {
        setErrorMessage(null);
        setSearchResults(null);
        setSearchDraft('');
        setPageLayers({});
        pageLayerCache.current.clear();

        const response = await apiFetch(`/api/books/${currentBookId}/manifest`);
        if (!response.ok) {
          throw new Error('교과서 정보를 불러오지 못했습니다.');
        }

        const data = (await response.json()) as BookManifest;
        if (ignore) {
          return;
        }

        setManifest(data);
        setCurrentPage((page) => clampPage(page, data.pageCount));
      } catch (error) {
        setErrorMessage(error instanceof Error ? error.message : '교과서 정보를 불러오지 못했습니다.');
      }
    }

    void loadManifest();
    return () => {
      ignore = true;
    };
  }, [currentBookId]);

  useEffect(() => {
    if (!manifest) {
      return;
    }

    setPageInput(String(currentPage));
    const params = new URLSearchParams(window.location.search);
    params.set('book', manifest.bookId);
    params.set('page', String(currentPage));
    window.history.replaceState(null, '', `?${params.toString()}`);
  }, [currentPage, manifest]);

  useEffect(() => {
    if (!manifest || !manifest.textLayerAvailable) {
      return;
    }

    let cancelled = false;
    const bookId = manifest.bookId;

    async function ensureVisibleLayers() {
      for (const page of visiblePages) {
        const cacheKey = `${bookId}:${page}`;
        const cached = pageLayerCache.current.get(cacheKey);
        if (cached) {
          setPageLayers((current) => ({ ...current, [page]: cached }));
          continue;
        }

        const response = await apiFetch(`/api/books/${bookId}/pages/${page}/text`);
        if (!response.ok) {
          continue;
        }

        const data = (await response.json()) as TextLayerPage;
        if (cancelled) {
          return;
        }

        pageLayerCache.current.set(cacheKey, data);
        setPageLayers((current) => ({ ...current, [page]: data }));
      }
    }

    void ensureVisibleLayers();
    return () => {
      cancelled = true;
    };
  }, [manifest, visiblePages]);

  useEffect(() => {
    if (!manifest) {
      return;
    }

    const pagesToWarm = new Set<number>();
    visiblePages.forEach((page) => {
      pagesToWarm.add(page);
      if (page > 1) {
        pagesToWarm.add(page - 1);
      }
      if (page < manifest.pageCount) {
        pagesToWarm.add(page + 1);
      }
    });

    const scalesToWarm = [requestedScale, ...adjacentScales(requestedScale)];
    for (const page of pagesToWarm) {
      for (const scale of scalesToWarm) {
        const img = new Image();
        img.src = `/api/books/${manifest.bookId}/pages/${page}/image?scale=${scale}`;
      }
    }
  }, [manifest, requestedScale, visiblePages]);

  const handleSearchSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!manifest) {
      return;
    }

    setIsSearching(true);
    setSearchError(null);

    try {
      const response = await apiFetch(`/api/books/${manifest.bookId}/search?q=${encodeURIComponent(searchDraft)}`);
      const payload = (await response.json()) as SearchResponse | { message?: string };
      if (!response.ok) {
        throw new Error('message' in payload ? payload.message ?? '검색에 실패했습니다.' : '검색에 실패했습니다.');
      }
      setSearchResults(payload as SearchResponse);
    } catch (error) {
      setSearchError(error instanceof Error ? error.message : '검색에 실패했습니다.');
    } finally {
      setIsSearching(false);
    }
  };

  const currentLabel = manifest ? formatVisiblePageLabel(currentPage, manifest.pageCount, useSpread) : '-';

  return (
    <div className="app-shell" onContextMenu={(event) => event.preventDefault()}>
      <aside className={`library-panel ${sidebarOpen ? 'is-open' : ''}`}>
        <div className="library-panel__header">
          <p className="eyebrow">Library</p>
          <h1>교과서 뷰어</h1>
          <p className="library-panel__description">원본 PDF는 브라우저에 직접 전달하지 않고 서버 렌더 이미지만 노출합니다.</p>
        </div>

        <div className="library-search">
          <form className="search-form" onSubmit={handleSearchSubmit}>
            <input
              value={searchDraft}
              onChange={(event) => setSearchDraft(event.target.value)}
              placeholder="현재 책에서 단어 검색"
              aria-label="현재 책 검색"
            />
            <button type="submit" disabled={!manifest || isSearching}>
              {isSearching ? '검색 중' : '검색'}
            </button>
          </form>

          {searchError ? <p className="status status--error">{searchError}</p> : null}
          {searchResults ? (
            <div className="search-results">
              <div className="search-results__meta">
                <span>{searchResults.total}개 결과</span>
                <span className="status">{searchResults.query}</span>
              </div>
              <ul>
                {searchResults.results.map((result) => (
                  <li key={`${result.page}-${result.matches}`}>
                    <button
                      type="button"
                      className="search-hit"
                      onClick={() => {
                        setCurrentPage(result.page);
                        setSidebarOpen(false);
                      }}
                    >
                      <span className="search-hit__page">{result.page}쪽</span>
                      <span>{result.snippet}</span>
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>

        <div className="book-groups">
          {library?.subjects.map((subject) => (
            <section key={subject.name} className="book-group">
              <h2>{subject.name}</h2>
              <ul>
                {subject.books.map((book) => (
                  <li key={book.bookId}>
                    <button
                      type="button"
                      className={`book-button ${book.bookId === currentBookId ? 'is-active' : ''}`}
                      onClick={() => {
                        setCurrentBookId(book.bookId);
                        setCurrentPage(1);
                        setSidebarOpen(false);
                      }}
                    >
                      <span>{book.title}</span>
                      <small>{book.pageCount}쪽</small>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ))}
        </div>
      </aside>

      <div className="viewer-shell">
        <header className="topbar">
          <div className="topbar__title">
            <button type="button" className="sidebar-toggle" onClick={() => setSidebarOpen((open) => !open)}>
              책 목록
            </button>
            <div>
              <p className="eyebrow">Secure Viewer</p>
              <h2>{manifest?.title ?? '교과서 선택 중'}</h2>
            </div>
          </div>

          <div className="topbar__controls">
            <div className="control-strip">
              <button type="button" onClick={() => manifest && setCurrentPage(getPreviousPage(currentPage, manifest.pageCount, useSpread))}>
                이전
              </button>
              <form
                className="page-form"
                onSubmit={(event) => {
                  event.preventDefault();
                  if (!manifest) {
                    return;
                  }
                  setCurrentPage(clampPage(Number(pageInput), manifest.pageCount));
                }}
              >
                <input value={pageInput} onChange={(event) => setPageInput(event.target.value)} aria-label="페이지 이동" />
                <span>/ {manifest?.pageCount ?? 0}</span>
              </form>
              <button type="button" onClick={() => manifest && setCurrentPage(getNextPage(currentPage, manifest.pageCount, useSpread))}>
                다음
              </button>
            </div>

            <div className="control-strip">
              <button type="button" className={viewMode === 'single' ? 'is-selected' : ''} onClick={() => setViewMode('single')}>
                1쪽
              </button>
              <button
                type="button"
                className={viewMode === 'spread' ? 'is-selected' : ''}
                onClick={() => setViewMode('spread')}
                disabled={!canUseSpread}
              >
                2쪽
              </button>
              <select value={zoomMode} onChange={(event) => setZoomMode(event.target.value as ZoomMode)} aria-label="확대 설정">
                <option value="fit-width">가로 맞춤</option>
                <option value="fit-page">페이지 맞춤</option>
                <option value="100">100%</option>
                <option value="150">150%</option>
                <option value="200">200%</option>
              </select>
            </div>
          </div>
        </header>

        <main className="viewer-main">
          <div className="viewer-meta">
            <span>{manifest?.subject ?? '-'}</span>
            <span>{currentLabel} / {manifest?.pageCount ?? '-'}</span>
            <span>렌더 배율 {requestedScale}x</span>
          </div>

          {errorMessage ? <p className="status status--error">{errorMessage}</p> : null}

          <section className={`page-stage ${useSpread ? 'is-spread' : ''} zoom-${zoomMode}`}>
            {manifest ? (
              visiblePages.map((page) => (
                <PageSurface
                  key={`${manifest.bookId}-${page}-${requestedScale}-${zoomMode}`}
                  manifest={manifest}
                  page={page}
                  imageScale={requestedScale}
                  zoomMode={zoomMode}
                  textLayer={pageLayers[page]}
                />
              ))
            ) : (
              <div className="empty-state">PDF 메타데이터를 불러오는 중입니다.</div>
            )}
          </section>
        </main>
      </div>

      {blockedPrint ? (
        <div className="print-blocker" role="alertdialog" aria-modal="true">
          <div className="print-blocker__card">
            <p className="eyebrow">Print Blocked</p>
            <h3>이 뷰어에서는 인쇄가 비활성화되어 있습니다.</h3>
            <p>페이지는 화면 열람 전용으로 제공됩니다.</p>
            <button type="button" onClick={() => setBlockedPrint(false)}>
              닫기
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

function PageSurface({
  manifest,
  page,
  imageScale,
  zoomMode,
  textLayer
}: {
  manifest: BookManifest;
  page: number;
  imageScale: 1 | 1.5 | 2;
  zoomMode: ZoomMode;
  textLayer?: TextLayerPage;
}) {
  const containerRef = useRef<HTMLElement | null>(null);
  const [containerHeight, setContainerHeight] = useState(1);

  useEffect(() => {
    if (!containerRef.current) {
      return;
    }

    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];
      if (entry) {
        setContainerHeight(entry.contentRect.height || 1);
      }
    });

    observer.observe(containerRef.current);
    return () => observer.disconnect();
  }, []);

  return (
    <figure ref={containerRef} className={`page-card page-card--${zoomMode}`} style={{ aspectRatio: `${manifest.pageWidthPts} / ${manifest.pageHeightPts}` }}>
      <img
        src={`/api/books/${manifest.bookId}/pages/${page}/image?scale=${imageScale}`}
        alt={`${manifest.title} ${page}쪽`}
        loading="eager"
        draggable={false}
      />

      {textLayer ? (
        <div className="text-layer" style={{ fontSize: `${containerHeight}px` }}>
          {textLayer.blocks.map((block, index) => (
            <span
              key={`${page}-${index}`}
              className="text-layer__block"
              style={{
                left: `${block.leftPct * 100}%`,
                top: `${block.topPct * 100}%`,
                width: `${block.widthPct * 100}%`,
                height: `${block.heightPct * 100}%`,
                fontSize: `${Math.max(block.heightPct, 0.008)}em`
              }}
            >
              {block.text}
            </span>
          ))}
        </div>
      ) : null}

      <figcaption>{page}쪽</figcaption>
    </figure>
  );
}

function clampPage(page: number, totalPages: number): number {
  if (!Number.isFinite(page) || page < 1) {
    return 1;
  }
  return Math.min(totalPages, Math.round(page));
}

async function apiFetch(input: string, init?: RequestInit): Promise<Response> {
  const firstResponse = await fetch(input, {
    credentials: 'include',
    ...init
  });

  if (firstResponse.status !== 428) {
    return firstResponse;
  }

  await new Promise((resolve) => window.setTimeout(resolve, 60));
  return fetch(input, {
    credentials: 'include',
    ...init
  });
}
