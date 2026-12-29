export type Mark = {
  id: string
  time: number // seconds from the start of the recording
  kind: string
  note: string
  favorite: boolean
  weapon?: string
  headshot?: boolean
}

export function markerLabel(m:Mark,time:string) {
  return [m.kind+' '+time,m.weapon,m.headshot&&'Headshot'].filter(Boolean).join(' · ')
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
  const detailed = marks.some(m => m.weapon || m.headshot != null)
  const rows = [...marks].sort((a, b) => a.time - b.time).map(m =>
    [m.time.toFixed(3), cell(m.kind), m.favorite ? 'Yes' : 'No', cell(m.note),
     ...(detailed ? [cell(m.weapon ?? ''), m.headshot == null ? '' : m.headshot ? 'Yes' : 'No'] : [])].join(','))
  return ['Seconds,Event,Favorite,Note'+(detailed?',Weapon,Headshot':''), ...rows, ''].join('\r\n')
}

const frame = (time: number) => Math.round(time * 60)

// FCPXML 1.9 for the 1080p60 OBS profile. The source has one stereo mix.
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
    .replace(/"/g, '&quot;')
  const asset = `<asset id="${id}" name="${name}" start="0s" duration="${frame(duration)}/60s" hasVideo="1" format="r1" hasAudio="1" audioSources="1" audioChannels="2" audioRate="48000">
      <media-rep kind="original-media" src="${url}"/>
    </asset>`
  return {asset,name,id}
}

// One asset-clip keeps picture and audio together. A single channel source
// maps both input channels in order so Resolve can use one stereo track.
export function clipXml(cuts:Cut[]):string {
  if (!cuts.length) throw Error('Select at least one highlight.')
  const sources=new Map<string,ReturnType<typeof sourceInfo>>()
  const items:string[]=[]
  let cursor=0
  for (const {start,end,duration,path} of cuts) {
    const from=frame(start), length=frame(end)-from
    if(![start,end,duration].every(Number.isFinite)||start<0||end>duration||length<=0)
      throw Error('Invalid highlight boundaries.')
    let src=sources.get(path)
    if(!src){
      src=sourceInfo(path,duration,'r'+(sources.size+2))
      sources.set(path,src)
    }
    items.push(`<asset-clip ref="${src.id}" name="${src.name}" offset="${cursor}/60s" start="${from}/60s" duration="${length}/60s" format="r1">
            <audio-channel-source srcCh="1, 2" role="dialogue"/>
          </asset-clip>`)
    cursor+=length
  }
  return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE fcpxml>
<fcpxml version="1.9">
  <resources>
    <format id="r1" name="FFVideoFormat1080p60" frameDuration="1/60s" width="1920" height="1080" colorSpace="1-1-1 (Rec. 709)"/>
    ${Array.from(sources.values(),s=>s.asset).join('\n    ')}
  </resources>
  <library>
    <event name="Roundcut">
      <project name="Highlights">
        <sequence format="r1" duration="${cursor}/60s" tcStart="0s" tcFormat="NDF" audioLayout="stereo" audioRate="48k">
          <spine>
          ${items.join('\n          ')}
          </spine>
        </sequence>
      </project>
    </event>
  </library>
</fcpxml>
`
}

// Only change the playback position. Exports and edits use the event time.
export function reviewTime(mark: Pick<Mark, 'kind' | 'time'>, preRoll=3): number {
  const lead = mark.kind === 'Kill' || mark.kind === 'Death' ? preRoll : 0
  return Math.max(0, mark.time - lead)
}
