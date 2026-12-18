import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { videoFonts } from './videoMaker';

/** Fonts the video tool can use for texts and subtitles. */
export function VideoFonts() {
  const { t } = useTranslation();
  const [fonts, setFonts] = useState(videoFonts.list());
  const [failed, setFailed] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const add = async (file?: File) => {
    if (!file) return;
    try { await videoFonts.add(file); setFailed(false); } catch { setFailed(true); }
    setFonts(videoFonts.list()); if (input.current) input.current.value = '';
  };
  return <div className="video-fonts">
    <h4>{t('videoFonts')}</h4>
    <p className="muted">{t('videoFontsHint')}</p>
    {fonts.map(name => <div key={name} className="video-font-item"><span dir="auto">{name}</span><button type="button" className="secondary-button" onClick={() => { videoFonts.remove(name); setFonts(videoFonts.list()); }}>{t('delete')}</button></div>)}
    <input ref={input} type="file" accept=".ttf,.otf,.woff,.woff2,font/*" hidden onChange={event => void add(event.target.files?.[0])} />
    <div className="saf-actions"><button type="button" className="secondary-button" onClick={() => input.current?.click()}>{t('videoFontAdd')}</button></div>
    {failed && <p role="status">{t('videoFontFailed')}</p>}
  </div>;
}
