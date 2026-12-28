export type Mark = {
  id: string
  time: number // seconds from the start of the recording
  kind: string
  note: string
  favorite: boolean
}

export function ranges(marks: Mark[], duration: number): { start: number; end: number }[] {
  if (!Number.isFinite(duration) || duration <= 0) return []
  const selected = marks.filter(m => m.favorite && m.time >= 0 && m.time <= duration)
    .sort((a, b) => a.time - b.time)
  const result: { start: number; end: number }[] = []
  for (const { time } of selected) {
    const start = Math.max(0, time - 8)
    const end = Math.min(duration, time + 4)
    const last = result[result.length - 1]
    if (last && start <= last.end) last.end = end
    else result.push({ start, end })
  }
  return result
}

function cell(value: string) {
  // Notes and custom labels must stay text when opened in a spreadsheet.
  const prefix = /^\s*[=+\-@]|^[\r\n\t]/.test(value) ? "'" : ''
  return '"' + prefix + value.replace(/"/g, '""') + '"'
}

export function csv(marks: Mark[]): string {
  const rows = [...marks].sort((a, b) => a.time - b.time).map(m =>
    [m.time.toFixed(3), cell(m.kind), m.favorite ? 'Yes' : 'No', cell(m.note)].join(','))
  return ['Seconds,Event,Favorite,Note', ...rows, ''].join('\r\n')
}

const rate = '<rate><timebase>60</timebase><ntsc>FALSE</ntsc></rate>'
const timecode = '<timecode>' + rate + '<string>00:00:00:00</string><frame>0</frame><displayformat>NDF</displayformat></timecode>'
const video = '<samplecharacteristics>' + rate + '<width>1920</width><height>1080</height><anamorphic>FALSE</anamorphic><pixelaspectratio>square</pixelaspectratio><fielddominance>none</fielddominance></samplecharacteristics>'
const audio = '<samplecharacteristics><depth>16</depth><samplerate>48000</samplerate></samplecharacteristics>'
const frame = (time: number) => Math.round(time * 60)

// FCP7 interchange for the 1080p60 OBS profile. The source has one stereo mix.
export function xml(marks: Mark[], duration: number, path: string): string {
  const cuts = ranges(marks, duration)
  if (!cuts.length || frame(duration) < 1) throw new Error('Select a favorite within the recording first.')
  return clipXml(cuts.map(c=>({...c,duration,path})))
}

export type Cut = {start:number,end:number,path:string,duration:number}

function sourceInfo(path:string,duration:number,id:string) {
  const local = path.replace(/^\\\\\?\\/, '').replace(/\\/g, '/')
  if (!/^[A-Za-z]:\/.+/.test(local)) throw new Error('Select a recording on a local Windows drive.')
  const url = 'file:///' + local.slice(0, 3) + local.slice(3).split('/').map(encodeURIComponent).join('/')
  const name = local.slice(local.lastIndexOf('/') + 1)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  const source = '<name>' + name + '</name><duration>' + frame(duration) + '</duration>' + rate
  const file = '<file id="'+id+'">' + source + '<pathurl>' + url + '</pathurl>' + timecode +
    '<media><video>' + video + '</video><audio>' + audio + '<channelcount>2</channelcount></audio></media></file>'

  return {file,source,id}
}

// Keep the user's selection order and manual cut boundaries, even across VODs.
export function clipXml(cuts:Cut[]):string {
  if (!cuts.length) throw Error('Select at least one highlight.')
  const sources=new Map<string,ReturnType<typeof sourceInfo>>()
  const tracks = [
    { kind: 'video', index: 1, items: '' },
    { kind: 'audio', index: 1, items: '' },
    { kind: 'audio', index: 2, items: '' },
  ]
  let cursor = 0
  cuts.forEach(({ start, end, duration, path }, i) => {
    if(![start,end,duration].every(Number.isFinite)||start<0||end>duration||frame(end)<=frame(start))
      throw Error('Invalid highlight boundaries.')
    const first=!sources.has(path)
    if(first)sources.set(path,sourceInfo(path,duration,'source-'+(sources.size+1)))
    const src=sources.get(path)!
    const from = frame(start)
    const to = frame(end)
    const next = cursor + to - from
    const id = (track: number) => 'cut-' + (i + 1) + '-' + track
    const links = tracks.map(({ kind, index }, t) =>
      '<link><linkclipref>' + id(t) + '</linkclipref><mediatype>' + kind + '</mediatype>' +
      '<trackindex>' + index + '</trackindex><clipindex>' + (i + 1) + '</clipindex>' +
      (kind === 'audio' ? '<groupindex>1</groupindex>' : '') + '</link>').join('')
    tracks.forEach((track, t) => {
      track.items += '<clipitem id="' + id(t) + '">' + src.source +
        '<start>' + cursor + '</start><end>' + next + '</end><in>' + from + '</in><out>' + to + '</out>' +
        (first && t === 0 ? src.file : '<file id="'+src.id+'"/>') +
        '<sourcetrack><mediatype>' + track.kind + '</mediatype><trackindex>' + track.index +
        '</trackindex></sourcetrack>' + links + '</clipitem>\n'
    })
    cursor = next
  })
  const track = (i: number) => '<track>' + tracks[i].items + '</track>'
  return '<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE xmeml>\n<xmeml version="5">\n' +
    '<sequence id="highlights"><name>Highlights</name><duration>' + cursor + '</duration>' + rate + timecode +
    '<media><video><format>' + video + '</format>' + track(0) + '</video>' +
    '<audio><numOutputChannels>2</numOutputChannels><format>' + audio + '</format>' +
    track(1) + track(2) + '</audio></media></sequence></xmeml>\n'
}

// Only change the playback position. Exports and edits use the event time.
export function reviewTime(mark: Pick<Mark, 'kind' | 'time'>, preRoll=3): number {
  const lead = mark.kind === 'Kill' || mark.kind === 'Death' ? preRoll : 0
  return Math.max(0, mark.time - lead)
}
