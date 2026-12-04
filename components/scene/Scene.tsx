import Bus from './Bus';

/** The world outside: sky, scenery strips that slide past, the road, and the bus.
 *  Everything here is decorative; the scene, sky and weather engines fill and animate it. */
export default function Scene() {
  return (
    <div className="scene" id="scene" aria-hidden="true">
      <div className="sky">
        {/* the track slides the glow across with a transform: moving it by `left` counted as layout shift */}
        <span className="glow-track">
          <span className="glow" />
        </span>
        <span className="sunrays" />
        <span className="sun" />
        <span className="moon" />
        <span className="overcast" />
      </div>
      <div className="layer l-sky"><div className="track" /></div>
      <span className="rainbow" />
      <div className="flock" />
      <div className="layer l-far"><div className="track" /></div>
      {/* hills and verge are filled only by Blender renders (art/SCENERY-PLAN.md); empty until then */}
      <div className="layer l-hills"><div className="track" /></div>
      <div className="layer l-plain"><div className="track" /></div>
      <div className="layer l-mid"><div className="track" /></div>
      <span className="mist" />
      <div className="layer l-poles"><div className="track" /></div>
      <span className="wetveil" />
      <div className="layer l-road"><div className="track" /></div>
      <div className="layer l-verge"><div className="track" /></div>
      <Bus />
      <span className="flash" />
    </div>
  );
}
