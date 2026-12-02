import { useEffect, useRef, useState } from 'react'
import { api, assetUrl } from '../api.js'
import { hasCapability } from '../permissions.js'
import { readImageSize, validateAssetFile, validateCampaignId } from '../validation.js'

export default function Assets({ capabilities = [], showToast }) {
  const [targets, setTargets] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)
  const [targetError, setTargetError] = useState(null)
  const [campaignId, setCampaignId] = useState('')
  const [mediaError, setMediaError] = useState(null)
  const [uploadedMedia, setUploadedMedia] = useState(null)
  const [uploadingTarget, setUploadingTarget] = useState(false)
  const [uploadingMedia, setUploadingMedia] = useState(false)
  const targetRef = useRef(null)
  const mediaRef = useRef(null)

  const canUploadTarget = hasCapability(capabilities, 'createImageTarget')
  const canUploadMedia = hasCapability(capabilities, 'storeMedia')

  useEffect(() => {
    let active = true
    api
      .listImageTargets()
      .then((data) => {
        if (active) setTargets(data)
      })
      .catch((err) => {
        if (active) setError(err.message)
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [])

  async function handleTarget(event) {
    const file = event.target.files && event.target.files[0]
    event.target.value = ''
    if (!file) return
    const idError = validateCampaignId(campaignId)
    if (idError) {
      setTargetError(idError)
      return
    }
    const errors = validateAssetFile(file, 'target')
    if (errors.file) {
      setTargetError(errors.file)
      return
    }
    const size = await readImageSize(file)
    if (size && (size.width < 640 || size.height < 480)) {
      setTargetError(`Resolución insuficiente (${size.width}×${size.height}). Mínimo 640 × 480 px.`)
      return
    }

    setUploadingTarget(true)
    setTargetError(null)
    setError(null)
    try {
      const created = await api.createImageTarget(file, campaignId.trim())
      setTargets((current) => {
        const withoutDup = current.filter((t) => t.name !== created.name)
        return [...withoutDup, created].sort((a, b) => a.name.localeCompare(b.name))
      })
      showToast && showToast(`Afiche ${created.name} con QR de ${campaignId.trim()} generado correctamente.`)
    } catch (err) {
      setError(err.message)
    } finally {
      setUploadingTarget(false)
    }
  }

  async function handleMedia(event) {
    const file = event.target.files && event.target.files[0]
    event.target.value = ''
    if (!file) return
    const errors = validateAssetFile(file, 'media')
    if (errors.file) {
      setMediaError(errors.file)
      return
    }

    setUploadingMedia(true)
    setMediaError(null)
    setError(null)
    try {
      const media = await api.uploadMedia(file)
      setUploadedMedia(media)
      showToast && showToast('Medio AR subido correctamente.')
    } catch (err) {
      setError(err.message)
    } finally {
      setUploadingMedia(false)
    }
  }

  if (!canUploadTarget && !canUploadMedia) {
    return (
      <div className="card p-10 text-center text-[#657069]">
        Tu rol no tiene permisos para gestionar la producción AR.
      </div>
    )
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-display font-extrabold text-xl">Producción AR</h1>
        <p className="text-sm text-[#657069]">
          Genera image targets y sube medios. El servidor verifica firma, resolución, contraste y códec.
        </p>
      </div>

      {error && <div className="p-3 rounded-xl bg-red-50 border border-red-200 text-red-700 text-sm">{error}</div>}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {canUploadTarget && (
          <section className="card p-5 space-y-3">
            <h2 className="font-display font-bold text-[#18241e]">Afiches objetivo</h2>
            <p className="text-xs text-[#657069]">PNG o JPG, al menos 640 × 480 px, máx. 15 MB y alto contraste.</p>
            <div className="space-y-1">
              <label htmlFor="qr-campaign-id" className="block text-xs font-semibold text-[#4a5750]">
                ID de la campaña destino del QR
              </label>
              <input
                id="qr-campaign-id"
                value={campaignId}
                onChange={(event) => {
                  setCampaignId(event.target.value)
                  setTargetError(null)
                }}
                placeholder="Ej. camp-cafe-altura"
                className="w-full px-3 py-2 rounded-xl border border-[#dcdad2] text-sm focus:outline-none focus:ring-2 focus:ring-[#1b4332]/20"
              />
              <p className="text-[11px] text-[#657069]">
                El QR de la franja inferior abrirá <code>/ar/{campaignId.trim() || 'ID-campaña'}</code>. Usa el mismo ID al crear la campaña.
              </p>
            </div>
            <input ref={targetRef} type="file" accept="image/png,image/jpeg" className="hidden" onChange={handleTarget} />
            <button
              onClick={() => targetRef.current?.click()}
              disabled={uploadingTarget}
              className="btn-primary px-4 py-2.5 rounded-xl text-sm font-bold disabled:opacity-50"
            >
              {uploadingTarget ? 'Generando objetivo…' : 'Generar nuevo image target'}
            </button>
            {targetError && <p className="text-xs text-red-700">{targetError}</p>}

            {loading ? (
              <p className="text-xs text-[#657069]">Cargando afiches…</p>
            ) : targets.length === 0 ? (
              <p className="text-xs text-[#657069]">Todavía no hay afiches generados.</p>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                {targets.map((target) => (
                  <div key={target.name} className="rounded-xl border border-[#e6e4dc] p-2">
                    <img
                      src={assetUrl(target.thumbnail || target.imagePath)}
                      alt={target.name}
                      className="w-full h-20 object-cover rounded-lg bg-[#f1f3ef]"
                    />
                    <div className="mt-1 text-xs font-semibold text-[#18241e] truncate">{target.name}</div>
                    {target.contrastScore != null && (
                      <div className="text-[10px] text-[#657069]">Contraste {target.contrastScore}/100</div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        {canUploadMedia && (
          <section className="card p-5 space-y-3">
            <h2 className="font-display font-bold text-[#18241e]">Contenido AR</h2>
            <p className="text-xs text-[#657069]">MP4 con H.264, PNG o JPG. Máx. 15 MB.</p>
            <input
              ref={mediaRef}
              type="file"
              accept="video/mp4,image/png,image/jpeg"
              className="hidden"
              onChange={handleMedia}
            />
            <button
              onClick={() => mediaRef.current?.click()}
              disabled={uploadingMedia}
              className="btn-primary px-4 py-2.5 rounded-xl text-sm font-bold disabled:opacity-50"
            >
              {uploadingMedia ? 'Subiendo…' : 'Subir video o imagen'}
            </button>
            {mediaError && <p className="text-xs text-red-700">{mediaError}</p>}
            {uploadedMedia && (
              <div className="rounded-xl bg-[#f4f8f1] border border-[#d8e9b4] p-3 space-y-1">
                <div className="text-xs font-semibold text-[#18241e]">Último medio subido</div>
                <code className="block text-[11px] text-[#4a5750] break-all">{uploadedMedia.url}</code>
                <div className="text-[11px] text-[#657069]">
                  {uploadedMedia.mimeType} · {uploadedMedia.sizeBytes} bytes
                </div>
                {String(uploadedMedia.mimeType).startsWith('image/') ? (
                  <img src={assetUrl(uploadedMedia.url)} alt="Vista previa" className="mt-2 w-32 rounded-lg" />
                ) : (
                  <video
                    src={assetUrl(uploadedMedia.url)}
                    controls
                    muted
                    playsInline
                    className="mt-2 w-full max-w-xs rounded-lg bg-black"
                  />
                )}
              </div>
            )}
          </section>
        )}
      </div>
    </div>
  )
}
