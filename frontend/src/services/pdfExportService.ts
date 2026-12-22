import { Platform } from 'react-native';
import * as Print from 'expo-print';
import * as Sharing from 'expo-sharing';
import { ExportAyarlari, Soru } from '../types/models';
import { renderMiniOptikPng } from './miniOptikService';

declare global {
  interface Window {
    html2canvas?: any;
    jspdf?: any;
    jsPDF?: any;
  }
}

function escapeHtml(str?: string | null): string {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function cleanSoruText(str?: string | null): string {
  if (!str) return '';
  return String(str)
    .replace(/^\s*(?:<\/?[a-zA-Z0-9]+\s*\/?>|\/?>)+\s*/g, '')
    .replace(/\s*(?:<\/?[a-zA-Z0-9]+\s*\/?>|\/?>)+\s*$/g, '')
    .trim();
}

function shuffleArray<T>(items: T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

async function ensurePdfLibsLoaded(): Promise<{ html2canvas: any; JsPdfCtor: any }> {
  const loadScript = (id: string, src: string) =>
    new Promise<void>((resolve, reject) => {
      if (document.getElementById(id)) {
        resolve();
        return;
      }
      const s = document.createElement('script');
      s.id = id;
      s.src = src;
      s.onload = () => resolve();
      s.onerror = () => reject(new Error(`Kütüphane yüklenemedi: ${src}`));
      document.head.appendChild(s);
    });

  if (!window.html2canvas) {
    await loadScript(
      'mgtest-html2canvas-cdn',
      'https://cdnjs.cloudflare.com/ajax/libs/html2canvas/1.4.1/html2canvas.min.js'
    );
  }
  if (!window.jspdf?.jsPDF && !window.jsPDF) {
    await loadScript(
      'mgtest-jspdf-cdn',
      'https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js'
    );
  }
  const JsPdfCtor = window.jspdf?.jsPDF || window.jsPDF;
  if (!window.html2canvas || !JsPdfCtor) {
    throw new Error('PDF kütüphaneleri (html2canvas / jsPDF) yüklenemedi.');
  }
  return { html2canvas: window.html2canvas, JsPdfCtor };
}

function buildAnswerKeyInnerHtml(sorular: Soru[], ayarlar: ExportAyarlari, baslik: string): string {
  if (ayarlar.detayliCevapAnahtari) {
    const rows = sorular
      .map(
        (s, idx) => `
      <div style="display:flex;justify-content:space-between;padding:4px 8px;border-bottom:1px dashed #e2e8f0;font-size:9pt;">
        <span><b>${idx + 1}. ${escapeHtml(s.dogruSik)}</b></span>
        <span style="color:#475569;">${[s.dersAdi, s.konuAdi, s.kazanimAdi].filter(Boolean).map(escapeHtml).join(' | ')}</span>
      </div>`
      )
      .join('');
    return `<div style="margin-top:8px;"><div style="font-weight:700;font-size:10pt;margin-bottom:4px;">${escapeHtml(baslik)} - CEVAP ANAHTARI</div>${rows}</div>`;
  }

  const inlineItems = sorular
    .map(
      (s, idx) =>
        `<span style="white-space:nowrap;"><span style="color:#475569;">${idx + 1}-</span><b style="color:#0f172a;">${escapeHtml((s.dogruSik || '').toUpperCase())}</b></span>`
    )
    .join('<span style="color:#64748b;">, </span>');

  return `
    <div style="margin-top:5px;padding-top:4px;border-top:1px solid #1f2937;">
      <div style="font-weight:700;font-size:7.5pt;text-align:center;margin-bottom:2px;">${escapeHtml(baslik)} - CEVAP ANAHTARI</div>
      <div style="font-size:7.5pt;line-height:1.35;text-align:center;">${inlineItems}</div>
    </div>
  `;
}

async function exportWebPdf(sorular: Soru[], ayarlar: ExportAyarlari): Promise<Record<string, string>> {
  const { html2canvas, JsPdfCtor } = await ensurePdfLibsLoaded();
  const logoKonumu = ayarlar.logoKonumu || 'altBilgi';
  const showHeaderLogo = !!ayarlar.logoBase64 && (logoKonumu === 'ustBilgi' || logoKonumu === 'herIkisi');
  const showFooterLogo = !!ayarlar.logoBase64 && (logoKonumu === 'altBilgi' || logoKonumu === 'herIkisi');

  const PAGE_W_PX = 794;
  const PAGE_H_PX = 1123;
  const PAD_TOP = 26;
  const PAD_BOTTOM = 26;
  const PAD_SIDE = 30;
  const COL_GAP = ayarlar.sutunSayisi === 3 ? 16 : 22;
  const Q_GAP = 12 + (ayarlar.soruBoslukSatir || 0) * 16;

  const stage = document.createElement('div');
  stage.id = 'mgtest2-pdf-stage';
  stage.style.cssText = `position:fixed;top:0;left:-12000px;width:${PAGE_W_PX}px;background:#fff;color:#111827;font-family:Arial,Helvetica,sans-serif;z-index:-9999;box-sizing:border-box;`;

  const styleEl = document.createElement('style');
  styleEl.textContent = `
    #mgtest2-pdf-stage, #mgtest2-pdf-stage * { box-sizing: border-box; }
    .mgt-page { width:${PAGE_W_PX}px; height:${PAGE_H_PX}px; padding:${PAD_TOP}px ${PAD_SIDE}px ${PAD_BOTTOM}px ${PAD_SIDE}px; background:#fff; display:flex; flex-direction:column; justify-content:space-between; overflow:hidden; }
    .mgt-hdr { border-bottom:1.5px solid #1f2937; padding-bottom:5px; margin-bottom:8px; display:flex; align-items:center; justify-content:center; position:relative; min-height:36px; flex-shrink:0; }
    .mgt-hdr-logo { position:absolute; left:2px; top:50%; transform:translateY(-50%); max-height:30px; max-width:74px; width:auto; height:auto; object-fit:contain; opacity:0.35; pointer-events:none; }
    .mgt-hdr-center { text-align:center; padding:0 82px; width:100%; }
    .mgt-title { font-size:13pt; font-weight:700; margin:0; text-transform:uppercase; }
    .mgt-sub { font-size:8.5pt; color:#4b5563; margin:2px 0 0 0; }
    .mgt-stu { border:1px solid #374151; border-radius:3px; padding:4px 10px; margin-bottom:8px; font-size:8.5pt; display:flex; justify-content:space-between; background:#f9fafb; flex-shrink:0; }
    .mgt-row { flex:1 1 auto; min-height:0; width:100%; display:flex; flex-direction:row; gap:${COL_GAP}px; overflow:hidden; }
    .mgt-col { flex:1 1 0; width:0; min-width:0; height:100%; display:flex; flex-direction:column; position:relative; }
    .mgt-col:not(:last-child)::after { content:""; position:absolute; top:0; bottom:0; right:-${Math.round(COL_GAP / 2)}px; width:1px; background:#d1d5db; }
    .mgt-q { width:100%; margin-bottom:${Q_GAP}px; padding-bottom:6px; border-bottom:1px dashed #e5e7eb; }
    .mgt-q:last-child { margin-bottom:0; border-bottom:none; }
    .mgt-ftr { border-top:1px solid #e5e7eb; padding-top:2px; margin-top:4px; min-height:16px; display:flex; justify-content:space-between; align-items:center; position:relative; font-size:7.5pt; color:#6b7280; flex-shrink:0; }
    .mgt-ftr-logo { position:absolute; left:50%; top:50%; transform:translate(-50%,-42%); max-height:13px; max-width:46px; width:auto; height:auto; object-fit:contain; opacity:0.35; pointer-events:none; }
  `;
  stage.appendChild(styleEl);

  const usableW = PAGE_W_PX - PAD_SIDE * 2;
  const colW = Math.floor((usableW - (ayarlar.sutunSayisi - 1) * COL_GAP) / ayarlar.sutunSayisi);
  const pool = document.createElement('div');
  pool.style.cssText = `width:${colW}px;position:absolute;top:0;left:-5000px;visibility:hidden;`;
  stage.appendChild(pool);

  const pagesHolder = document.createElement('div');
  stage.appendChild(pagesHolder);
  document.body.appendChild(stage);

  const groupKeys: Record<string, string> = {};
  try {
    const letters = ['A', 'B', 'C', 'D'];
    const grupCount = ayarlar.grupSayisi || 1;

    for (let g = 0; g < grupCount; g++) {
      const list = (ayarlar.sorulariKaristir || grupCount > 1) ? shuffleArray(sorular) : sorular;
      const baslik = grupCount > 1 ? `${ayarlar.baslik} - ${letters[g]} KİTAPÇIĞI` : ayarlar.baslik;
      pool.innerHTML = '';

      const items = list.map((s, idx) => {
        const el = document.createElement('div');
        el.className = 'mgt-q';
        el.style.textAlign = ayarlar.hizalama;
        const fixedPx = Math.round(Math.max(20, Math.min(180, ayarlar.resimSabitGenislikMm || 75)) * (PAGE_W_PX / 210));
        const imgStyle =
          ayarlar.resimBoyutu === 'fit'
            ? 'width:100%;height:auto;display:block;'
            : ayarlar.resimBoyutu === 'fixed'
            ? `width:${fixedPx}px;max-width:100%;height:auto;display:block;`
            : ayarlar.resimBoyutu === 'original'
            ? 'max-width:100%;height:auto;'
            : 'max-width:100%;max-height:240px;width:auto;height:auto;';
        const choices = s.sikkarAyriMi
          ? (['A', 'B', 'C', 'D', 'E'] as const)
              .map((h) => {
                const cVal = cleanSoruText(s.siklar?.[h]);
                return cVal ? `<div style="font-size:9pt;margin-bottom:2px;"><b>${h})</b> ${escapeHtml(cVal)}</div>` : '';
              })
              .join('')
          : '';
        const cleanedQText = cleanSoruText(s.soruMetni);
        el.innerHTML = `
          <div style="display:flex;align-items:flex-start;gap:4px;margin-bottom:3px;">
            <span class="mgt-q-no" style="font-weight:700;font-size:10pt;">${idx + 1}.</span>
            ${s.soruMetniAyriMi && cleanedQText ? `<div style="font-size:9.5pt;line-height:1.35;">${escapeHtml(cleanedQText)}</div>` : ''}
          </div>
          ${s.soruResmi ? `<div style="margin:3px 0;"><img src="${s.soruResmi}" style="display:inline-block;${imgStyle}" /></div>` : ''}
          ${choices ? `<div style="padding-left:10px;margin-top:3px;">${choices}</div>` : ''}
        `;
        pool.appendChild(el);
        return { el, s, h: 0 };
      });

      const imgs = Array.from(pool.querySelectorAll('img'));
      await Promise.all(
        imgs.map((img) =>
          img.complete
            ? Promise.resolve()
            : new Promise((r) => {
                img.onload = r;
                img.onerror = r;
                setTimeout(r, 3000);
              })
        )
      );

      const makePage = (pNo: number) => {
        const p = document.createElement('div');
        p.className = 'mgt-page';
        if (pNo === 1 && ayarlar.gosterUstAltBilgi) {
          const hdr = document.createElement('div');
          hdr.className = 'mgt-hdr';
          hdr.innerHTML = `
            ${showHeaderLogo ? `<img class="mgt-hdr-logo" src="${ayarlar.logoBase64}" />` : ''}
            <div class="mgt-hdr-center" ${showHeaderLogo ? '' : 'style="padding:0 12px;"'}>
              <h1 class="mgt-title">${escapeHtml(baslik)}</h1>
              ${ayarlar.altBilgi ? `<p class="mgt-sub">${escapeHtml(ayarlar.altBilgi)}</p>` : ''}
            </div>
          `;
          p.appendChild(hdr);
        }
        if (pNo === 1 && ayarlar.gosterOgrenciBilgi) {
          const stu = document.createElement('div');
          stu.className = 'mgt-stu';
          stu.innerHTML = `<span><b>Adı Soyadı:</b> _______________________</span><span><b>Sınıf:</b> _________</span><span><b>No:</b> ________</span>`;
          p.appendChild(stu);
        }
        const row = document.createElement('div');
        row.className = 'mgt-row';
        for (let c = 0; c < ayarlar.sutunSayisi; c++) {
          const col = document.createElement('div');
          col.className = 'mgt-col';
          row.appendChild(col);
        }
        p.appendChild(row);

        const ftr = document.createElement('div');
        ftr.className = 'mgt-ftr';
        ftr.innerHTML = `
          <span>${ayarlar.gosterUstAltBilgi && ayarlar.altBilgi ? escapeHtml(ayarlar.altBilgi) : ''}</span>
          ${showFooterLogo ? `<img class="mgt-ftr-logo" src="${ayarlar.logoBase64}" />` : ''}
          <span>${ayarlar.gosterSayfaNo ? `Sayfa ${pNo}` : ''}</span>
        `;
        p.appendChild(ftr);
        return p;
      };

      let pageNo = 1;
      let curPage = makePage(pageNo);
      pagesHolder.appendChild(curPage);
      let cols = Array.from(curPage.querySelectorAll('.mgt-col')) as HTMLElement[];
      let colIdx = 0;
      let usedH = 0;

      const placedList: Soru[] = [];
      for (const item of items) {
        item.h = item.el.offsetHeight;
      }

      if (ayarlar.otomatikSigdir) {
        const remaining = [...items];
        while (remaining.length > 0) {
          const maxH = cols[colIdx].clientHeight;
          let pickIdx = -1;
          if (usedH === 0) {
            pickIdx = 0;
          } else {
            const avail = maxH - usedH;
            let bestH = -1;
            for (let k = 0; k < remaining.length; k++) {
              const needed = Q_GAP + remaining[k].h;
              if (needed <= avail && remaining[k].h > bestH) {
                bestH = remaining[k].h;
                pickIdx = k;
              }
            }
          }
          if (pickIdx === -1) {
            colIdx++;
            usedH = 0;
            if (colIdx >= ayarlar.sutunSayisi) {
              pageNo++;
              curPage = makePage(pageNo);
              pagesHolder.appendChild(curPage);
              cols = Array.from(curPage.querySelectorAll('.mgt-col')) as HTMLElement[];
              colIdx = 0;
            }
            continue;
          }
          const [picked] = remaining.splice(pickIdx, 1);
          const noSpan = picked.el.querySelector('.mgt-q-no');
          if (noSpan) noSpan.textContent = `${placedList.length + 1}.`;
          placedList.push(picked.s);
          cols[colIdx].appendChild(picked.el);
          usedH += (usedH > 0 ? Q_GAP : 0) + picked.h;
        }
      } else {
        for (const item of items) {
          const maxH = cols[colIdx].clientHeight;
          const needed = (usedH > 0 ? Q_GAP : 0) + item.h;
          if (usedH > 0 && usedH + needed > maxH) {
            colIdx++;
            usedH = 0;
            if (colIdx >= ayarlar.sutunSayisi) {
              pageNo++;
              curPage = makePage(pageNo);
              pagesHolder.appendChild(curPage);
              cols = Array.from(curPage.querySelectorAll('.mgt-col')) as HTMLElement[];
              colIdx = 0;
            }
          }
          placedList.push(item.s);
          cols[colIdx].appendChild(item.el);
          usedH += (usedH > 0 ? Q_GAP : 0) + item.el.offsetHeight;
        }
      }

      groupKeys[letters[g]] = placedList.map((s) => (s.dogruSik || ' ').toUpperCase()).join('');

      if (ayarlar.sonunaOptikEkle && placedList.length > 0) {
        const okumaAdresi =
          typeof window !== 'undefined' && window.location?.origin
            ? `${window.location.origin}/mgtest`
            : 'https://ogretmenajanda.runasp.net/mgtest';
        const rendered = await renderMiniOptikPng({
          kitapcik: letters[g],
          soruSayisi: placedList.length,
          secenekSayisi: 5,
          ogrenciNoEklensin: ayarlar.optikOgrenciNoEklensin !== false,
          noHane: ayarlar.optikNoHane || 5,
          soruSutun: ayarlar.optikSoruSutun || 3,
          balonCapMm: ayarlar.optikBalonCapMm || 4.9,
          yatayBoslukMm: ayarlar.optikYatayBoslukMm || 1.3,
          duseyBoslukMm: ayarlar.optikDuseyBoslukMm || 1.1,
          cevapAnahtari: placedList.length <= 50 ? groupKeys[letters[g]] : '',
          baslik: ayarlar.baslik,
          herkesOkusun: Boolean(ayarlar.optikHerkesOkusun),
          olusturanKullaniciAdi: ayarlar.olusturanKullaniciAdi || '',
          okumaAdresi,
          logoBase64: ayarlar.logoBase64 || null,
        });
        if (rendered?.pngBase64) {
          const colMaxUsed = Math.max(...cols.map((c) => c.scrollHeight), 0);
          const colAvail = cols[0]?.clientHeight || 0;
          // 794px width = 210mm -> ~3.4px per mm scaled inside usable width (734px / 210mm = 3.495px/mm)
          const estOptikHeightPx = Math.round((rendered.heightMm || 110) * 3.5);
          const optikBox = document.createElement('div');
          optikBox.style.flexShrink = '0';
          optikBox.style.marginTop = '6px';
          optikBox.style.paddingTop = '6px';
          optikBox.style.borderTop = '1px dashed #94a3b8';
          optikBox.innerHTML = `<img src="${rendered.pngBase64}" style="width:100%;height:auto;max-height:${estOptikHeightPx + 10}px;object-fit:contain;display:block;margin:0 auto;" />`;

          const forceNewPage = ayarlar.optikKonum === 'ayriSayfa' || (rendered.heightMm || 0) >= 250;
          if (!forceNewPage && colMaxUsed + estOptikHeightPx + 18 <= colAvail) {
            const ftrEl = curPage.querySelector('.mgt-ftr');
            if (ftrEl) curPage.insertBefore(optikBox, ftrEl);
            else curPage.appendChild(optikBox);
          } else {
            pageNo++;
            curPage = makePage(pageNo);
            const ftrEl = curPage.querySelector('.mgt-ftr');
            if (ftrEl) curPage.insertBefore(optikBox, ftrEl);
            else curPage.appendChild(optikBox);
            pagesHolder.appendChild(curPage);
          }
        }
      }

      if (ayarlar.anahtarli && placedList.length > 0) {
        if (ayarlar.anahtarKonum === 'sonSayfaAlti') {
          const keyBox = document.createElement('div');
          keyBox.style.flexShrink = '0';
          keyBox.innerHTML = buildAnswerKeyInnerHtml(placedList, ayarlar, baslik);
          const ftrEl = curPage.querySelector('.mgt-ftr');
          if (ftrEl) curPage.insertBefore(keyBox, ftrEl);
          else curPage.appendChild(keyBox);
        } else {
          pageNo++;
          const ansPage = document.createElement('div');
          ansPage.className = 'mgt-page';
          ansPage.innerHTML = `
            <div class="mgt-hdr">
              ${showHeaderLogo ? `<img class="mgt-hdr-logo" src="${ayarlar.logoBase64}" />` : ''}
              <div class="mgt-hdr-center" ${showHeaderLogo ? '' : 'style="padding:0 12px;"'}><h1 class="mgt-title">${escapeHtml(baslik)}</h1><p class="mgt-sub">CEVAP ANAHTARI</p></div>
            </div>
            <div style="flex:1;overflow:hidden;">${buildAnswerKeyInnerHtml(placedList, ayarlar, baslik)}</div>
            <div class="mgt-ftr"><span>${escapeHtml(ayarlar.altBilgi)}</span>${showFooterLogo ? `<img class="mgt-ftr-logo" src="${ayarlar.logoBase64}" />` : ''}<span>Sayfa ${pageNo}</span></div>
          `;
          pagesHolder.appendChild(ansPage);
        }
      }
    }

    pool.remove();
    const pageEls = Array.from(pagesHolder.querySelectorAll('.mgt-page')) as HTMLElement[];
    pageEls.forEach((el, idx) => el.setAttribute('data-pdf-page', String(idx)));

    const pdf = new JsPdfCtor({ unit: 'mm', format: 'a4', orientation: 'portrait' });
    for (let p = 0; p < pageEls.length; p++) {
      if (p > 0) pdf.addPage('a4', 'portrait');
      const canvas = await html2canvas(pageEls[p], {
        scale: 2,
        useCORS: true,
        backgroundColor: '#ffffff',
        logging: false,
        scrollX: 0,
        scrollY: 0,
        x: 0,
        y: 0,
        width: PAGE_W_PX,
        height: PAGE_H_PX,
        windowWidth: PAGE_W_PX,
        windowHeight: PAGE_H_PX,
        onclone: (clonedDoc: Document) => {
          const cs = clonedDoc.getElementById('mgtest2-pdf-stage');
          if (cs) {
            cs.style.position = 'fixed';
            cs.style.left = '0px';
            cs.style.top = '0px';
            cs.style.zIndex = '99999';
          }
          clonedDoc.querySelectorAll('#mgtest2-pdf-stage .mgt-page').forEach((cp: any) => {
            if (cp.getAttribute('data-pdf-page') !== String(p)) cp.style.display = 'none';
          });
        },
      });
      pdf.addImage(canvas.toDataURL('image/jpeg', 0.96), 'JPEG', 0, 0, 210, 297);
    }

    const safeName = `${(ayarlar.baslik || 'Sinav').replace(/[^a-zA-Z0-9ğüşıöçĞÜŞİÖÇ_-]/g, '_')}_${ayarlar.sutunSayisi}Sutun_${Date.now()}.pdf`;
    pdf.save(safeName);
    return groupKeys;
  } finally {
    stage.remove();
  }
}

export async function exportPdfDocument(sorular: Soru[], ayarlar: ExportAyarlari): Promise<Record<string, string>> {
  if (Platform.OS === 'web') {
    return await exportWebPdf(sorular, ayarlar);
  }

  const letters = ['A', 'B', 'C', 'D'];
  const count = ayarlar.grupSayisi || 1;
  const gapPx = 12 + (ayarlar.soruBoslukSatir || 0) * 16;
  const cols = ayarlar.sutunSayisi || 2;
  const sections: string[] = [];
  const groupKeys: Record<string, string> = {};

  for (let i = 0; i < count; i++) {
    const list = (ayarlar.sorulariKaristir || count > 1) ? shuffleArray(sorular) : sorular;
    groupKeys[letters[i]] = list.map((s) => (s.dogruSik || ' ').toUpperCase()).join('');
    const title = count > 1 ? `${ayarlar.baslik} - ${letters[i]} KİTAPÇIĞI` : ayarlar.baslik;
    const fixedMm = Math.max(20, Math.min(180, ayarlar.resimSabitGenislikMm || 75));
    const nativeImgStyle =
      ayarlar.resimBoyutu === 'fit'
        ? 'width:100%;height:auto;display:block;'
        : ayarlar.resimBoyutu === 'fixed'
        ? `width:${fixedMm}mm;max-width:100%;height:auto;display:block;`
        : ayarlar.resimBoyutu === 'original'
        ? 'max-width:100%;height:auto;'
        : 'max-width:100%;max-height:220px;width:auto;height:auto;';
    const qHtml = list
      .map((s, idx) => {
        const choices = s.sikkarAyriMi
          ? (['A', 'B', 'C', 'D', 'E'] as const)
              .map((h) => {
                const cVal = cleanSoruText(s.siklar?.[h]);
                return cVal ? `<div class="choice"><b>${h})</b> ${escapeHtml(cVal)}</div>` : '';
              })
              .join('')
          : '';
        const cleanedQText = cleanSoruText(s.soruMetni);
        return `
          <div class="question-block" style="margin-bottom:${gapPx}px;text-align:${ayarlar.hizalama};">
            <div><b>${idx + 1}.</b> ${s.soruMetniAyriMi && cleanedQText ? escapeHtml(cleanedQText) : ''}</div>
            ${s.soruResmi ? `<div><img src="${s.soruResmi}" style="${nativeImgStyle}" /></div>` : ''}
            ${choices ? `<div class="choices">${choices}</div>` : ''}
          </div>
        `;
      })
      .join('');

    const keyHtml = ayarlar.anahtarli
      ? `${ayarlar.anahtarKonum === 'sonSayfaAlti' ? '' : '<div class="page-break"></div>'}${buildAnswerKeyInnerHtml(list, ayarlar, title)}`
      : '';

    const logoKonumu = ayarlar.logoKonumu || 'altBilgi';
    const showHeaderLogo = !!ayarlar.logoBase64 && (logoKonumu === 'ustBilgi' || logoKonumu === 'herIkisi');

    sections.push(`
      <section>
        ${ayarlar.gosterUstAltBilgi ? `<div class="header-box">${showHeaderLogo ? `<img src="${ayarlar.logoBase64}" style="max-height:28px;max-width:70px;object-fit:contain;vertical-align:middle;margin-right:8px;opacity:0.35;" />` : ''}<div style="display:inline-block;vertical-align:middle;"><h1>${escapeHtml(title)}</h1>${ayarlar.altBilgi ? `<p>${escapeHtml(ayarlar.altBilgi)}</p>` : ''}</div></div>` : ''}
        ${ayarlar.gosterOgrenciBilgi ? `<div class="student-box"><span><b>Adı Soyadı:</b> _________________</span><span><b>Sınıf:</b> _______</span><span><b>No:</b> ______</span></div>` : ''}
        <div class="columns" style="column-count:${cols};">${qHtml}</div>
        ${keyHtml}
      </section>
    `);
    if (i < count - 1) sections.push('<div class="page-break"></div>');
  }

  const logoKonumuNative = ayarlar.logoKonumu || 'altBilgi';
  const showFooterLogoNative = !!ayarlar.logoBase64 && (logoKonumuNative === 'altBilgi' || logoKonumuNative === 'herIkisi');
  const footerLogoHtmlNative = showFooterLogoNative
    ? `<div style="position:fixed;bottom:2mm;left:0;right:0;text-align:center;pointer-events:none;"><img src="${ayarlar.logoBase64}" style="max-height:13px;max-width:46px;object-fit:contain;opacity:0.35;" /></div>`
    : '';

  const html = `<!DOCTYPE html><html lang="tr"><head><meta charset="utf-8" /><style>@page{size:A4 portrait;margin:10mm 10mm 12mm 10mm;}body{font-family:Arial,sans-serif;font-size:10pt;}.header-box{text-align:center;border-bottom:1.5px solid #1f2937;padding-bottom:6px;margin-bottom:8px;}.header-box h1{margin:0;font-size:13pt;}.student-box{display:flex;justify-content:space-between;border:1px solid #374151;padding:5px 10px;margin-bottom:10px;font-size:8.5pt;}.columns{column-gap:18px;column-rule:1px solid #d1d5db;}.question-block{break-inside:avoid;padding-bottom:6px;border-bottom:1px dashed #e5e7eb;}.choices{padding-left:10px;font-size:9pt;}.page-break{page-break-before:always;}</style></head><body>${footerLogoHtmlNative}${sections.join('')}</body></html>`;

  const { uri } = await Print.printToFileAsync({ html });
  if (await Sharing.isAvailableAsync()) {
    await Sharing.shareAsync(uri, { mimeType: 'application/pdf', dialogTitle: 'PDF Test Belgesini Paylaş / Kaydet' });
  }
  return groupKeys;
}
