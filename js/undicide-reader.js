/**
 * ============================================================================
 * UNDICIDE INTERACTIVE READER PREVIEW & LIVE SKELETON CONTROLLER
 * Demonstrates the 4 editorial reading themes, 3D spread page turns,
 * page-pinned sticky notes, studio TTS bar, and live preview skeleton state.
 * ============================================================================
 */
(function () {
  'use strict';

  const SPREADS = [
    {
      left: {
        kicker: 'CONTEMPORARY FICTION · CHAPTER I',
        heading: 'The Courtyard After Monsoon',
        copy: 'Rain still clung to the stone verandah when the first lantern was lit. Between the ledger books and brass weights, the ink stayed damp until morning.',
        footerLeft: 'Aruna Sen',
        footerRight: 'Page 14'
      },
      right: {
        kicker: 'UNDICIDE READER · SPREAD VIEW',
        heading: 'Notes Across Generations',
        copy: 'Every margin held a second voice. A date circled in ochre pencil, a line underlined twice, and the quiet persistence of pages preserved offline.',
        footerLeft: 'WARM PAPER · 2-PAGE',
        footerRight: 'Page 15',
        noteTitle: 'Page-Pinned Sticky Note · p. 15',
        noteBody: 'Notice the recurring courtyard motif linking Chapter I to the archival letters in Part III.'
      }
    },
    {
      left: {
        kicker: 'POETRY & SHAYARI · SECTION II',
        heading: 'Meter in Quiet Rooms',
        copy: 'Syllables settle like dust across cedar shelves; each couplet measures distance not in miles, but in the pause between two turns of a page.',
        footerLeft: 'Selected Verse',
        footerRight: 'Page 42'
      },
      right: {
        kicker: 'AUDIOBOOK & TTS SYNC',
        heading: 'Cadence & Breath',
        copy: 'Read in Warm Paper by afternoon light, switch to Sepia Archival at dusk, or drop into OLED Midnight without losing a single pinned annotation.',
        footerLeft: 'SEPIA / OLED READY',
        footerRight: 'Page 43',
        noteTitle: 'Page-Pinned Sticky Note · p. 43',
        noteBody: 'Bookmark synced to offline IndexedDB vault for instant commuter reading.'
      }
    },
    {
      left: {
        kicker: 'ACADEMIC MONOGRAPH · SECTION IV',
        heading: 'Edge Full-Text Indexing',
        copy: 'Automated PDF text extraction normalizes multi-column academic publications into searchable passages stored in Turso LibSQL alongside R2 delivery.',
        footerLeft: 'Systems Monograph',
        footerRight: 'Page 108'
      },
      right: {
        kicker: 'WATERMARKED STREAMING',
        heading: 'Author-First Distribution',
        copy: 'Each authorized reader session streams watermarked pages from Cloudflare R2 while verified author royalties settle transparently per order.',
        footerLeft: 'R2 + TURSO FTS',
        footerRight: 'Page 109',
        noteTitle: 'Page-Pinned Sticky Note · p. 109',
        noteBody: 'Citation reference: Section 4.2 covers webhook-verified Razorpay ledger entries.'
      }
    }
  ];

  const RATES = ['1.0x', '1.25x', '1.5x', '0.85x'];

  document.addEventListener('DOMContentLoaded', () => {
    const shell = document.getElementById('undicide-preview-shell');
    if (!shell) return;

    const modeBtns = shell.querySelectorAll('[data-undicide-mode]');
    const readerPanel = shell.querySelector('#undicide-reader-panel');
    const liveFrame = shell.querySelector('#undicide-live-frame');
    const liveImg = shell.querySelector('#undicide-live-img');

    const themeBtns = shell.querySelectorAll('[data-reader-theme-btn]');
    const spreadEl = shell.querySelector('#undicide-book-spread');
    const prevBtn = shell.querySelector('#undicide-prev-spread');
    const nextBtn = shell.querySelector('#undicide-next-spread');
    const noteToggleBtn = shell.querySelector('#undicide-note-toggle');
    const stickyNoteEl = shell.querySelector('#undicide-sticky-note');

    const leftKicker = shell.querySelector('#undicide-left-kicker');
    const leftHeading = shell.querySelector('#undicide-left-heading');
    const leftCopy = shell.querySelector('#undicide-left-copy');
    const leftFooterL = shell.querySelector('#undicide-left-footer-l');
    const leftFooterR = shell.querySelector('#undicide-left-footer-r');

    const rightKicker = shell.querySelector('#undicide-right-kicker');
    const rightHeading = shell.querySelector('#undicide-right-heading');
    const rightCopy = shell.querySelector('#undicide-right-copy');
    const rightFooterL = shell.querySelector('#undicide-right-footer-l');
    const rightFooterR = shell.querySelector('#undicide-right-footer-r');
    const noteTitleEl = shell.querySelector('#undicide-note-title');
    const noteBodyEl = shell.querySelector('#undicide-note-body');

    const audioPlayBtn = shell.querySelector('#undicide-audio-play');
    const audioStatusEl = shell.querySelector('#undicide-audio-status');
    const audioFillEl = shell.querySelector('#undicide-audio-fill');
    const audioRateBtn = shell.querySelector('#undicide-audio-rate');

    let spreadIdx = 0;
    let noteVisible = true;
    let isPlaying = false;
    let rateIdx = 0;
    let audioProgress = 38;
    let audioTimer = null;
    let turnTimer = null;
    let skeletonTimer = null;

    function renderSpread(animate) {
      const data = SPREADS[spreadIdx];
      if (!data || !spreadEl) return;

      const applyContent = () => {
        if (leftKicker) leftKicker.textContent = data.left.kicker;
        if (leftHeading) leftHeading.textContent = data.left.heading;
        if (leftCopy) leftCopy.textContent = data.left.copy;
        if (leftFooterL) leftFooterL.textContent = data.left.footerLeft;
        if (leftFooterR) leftFooterR.textContent = data.left.footerRight;

        if (rightKicker) rightKicker.textContent = data.right.kicker;
        if (rightHeading) rightHeading.textContent = data.right.heading;
        if (rightCopy) rightCopy.textContent = data.right.copy;
        if (rightFooterL) rightFooterL.textContent = data.right.footerLeft;
        if (rightFooterR) rightFooterR.textContent = data.right.footerRight;

        if (noteTitleEl) noteTitleEl.textContent = data.right.noteTitle;
        if (noteBodyEl) noteBodyEl.textContent = data.right.noteBody;
      };

      if (animate && !window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
        clearTimeout(turnTimer);
        spreadEl.classList.add('is-turning');
        turnTimer = setTimeout(() => {
          applyContent();
          spreadEl.classList.remove('is-turning');
        }, 170);
      } else {
        applyContent();
      }
    }

    function setMode(mode) {
      modeBtns.forEach(btn => {
        const active = btn.getAttribute('data-undicide-mode') === mode;
        btn.classList.toggle('is-active', active);
        btn.setAttribute('aria-selected', active ? 'true' : 'false');
      });

      if (mode === 'live') {
        if (readerPanel) readerPanel.hidden = true;
        if (liveFrame) {
          liveFrame.hidden = false;
          liveFrame.setAttribute('aria-busy', 'true');
          liveFrame.classList.add('is-loading');
          clearTimeout(skeletonTimer);

          const finishLoading = () => {
            skeletonTimer = setTimeout(() => {
              liveFrame.classList.remove('is-loading');
              liveFrame.setAttribute('aria-busy', 'false');
            }, 220);
          };

          if (liveImg && liveImg.complete && liveImg.naturalWidth > 0) {
            finishLoading();
          } else if (liveImg) {
            liveImg.addEventListener('load', finishLoading, { once: true });
            liveImg.addEventListener('error', finishLoading, { once: true });
          } else {
            finishLoading();
          }
        }
      } else {
        if (liveFrame) liveFrame.hidden = true;
        if (readerPanel) readerPanel.hidden = false;
      }
    }

    modeBtns.forEach(btn => {
      btn.addEventListener('click', () => {
        setMode(btn.getAttribute('data-undicide-mode'));
      });
    });

    themeBtns.forEach(btn => {
      btn.addEventListener('click', () => {
        const theme = btn.getAttribute('data-reader-theme-btn');
        themeBtns.forEach(b => {
          const isMatch = b === btn;
          b.classList.toggle('is-active', isMatch);
          b.setAttribute('aria-pressed', isMatch ? 'true' : 'false');
        });
        if (spreadEl && theme) {
          spreadEl.setAttribute('data-reader-theme', theme);
        }
      });
    });

    if (prevBtn) {
      prevBtn.addEventListener('click', () => {
        spreadIdx = (spreadIdx - 1 + SPREADS.length) % SPREADS.length;
        renderSpread(true);
      });
    }

    if (nextBtn) {
      nextBtn.addEventListener('click', () => {
        spreadIdx = (spreadIdx + 1) % SPREADS.length;
        renderSpread(true);
      });
    }

    if (noteToggleBtn && stickyNoteEl) {
      noteToggleBtn.addEventListener('click', () => {
        noteVisible = !noteVisible;
        stickyNoteEl.hidden = !noteVisible;
        noteToggleBtn.setAttribute('aria-pressed', noteVisible ? 'true' : 'false');
      });
    }

    function updateAudioPlayIcon() {
      if (!audioPlayBtn) return;
      audioPlayBtn.setAttribute('aria-pressed', isPlaying ? 'true' : 'false');
      audioPlayBtn.setAttribute('aria-label', isPlaying ? 'Pause audiobook preview' : 'Play audiobook preview');
      audioPlayBtn.innerHTML = isPlaying
        ? '<svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="4" width="4" height="16" rx="1"></rect><rect x="14" y="4" width="4" height="16" rx="1"></rect></svg>'
        : '<svg width="12" height="12" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><polygon points="6 4 20 12 6 20 6 4"></polygon></svg>';
    }

    if (audioPlayBtn) {
      audioPlayBtn.addEventListener('click', () => {
        isPlaying = !isPlaying;
        updateAudioPlayIcon();
        if (audioStatusEl) {
          audioStatusEl.textContent = isPlaying
            ? `Studio TTS Playing (${RATES[rateIdx]}) · Synchronized Paragraph Highlight`
            : 'Studio Audiobook / TTS Bar · Ready';
        }
        clearInterval(audioTimer);
        if (isPlaying) {
          audioTimer = setInterval(() => {
            const step = rateIdx === 1 ? 1.8 : rateIdx === 2 ? 2.4 : rateIdx === 3 ? 0.9 : 1.3;
            audioProgress = audioProgress >= 96 ? 8 : audioProgress + step;
            if (audioFillEl) {
              audioFillEl.style.width = `${audioProgress.toFixed(1)}%`;
            }
          }, 250);
        }
      });
    }

    if (audioRateBtn) {
      audioRateBtn.addEventListener('click', () => {
        rateIdx = (rateIdx + 1) % RATES.length;
        audioRateBtn.textContent = RATES[rateIdx];
        if (isPlaying && audioStatusEl) {
          audioStatusEl.textContent = `Studio TTS Playing (${RATES[rateIdx]}) · Synchronized Paragraph Highlight`;
        }
      });
    }

    renderSpread(false);
  });
})();
