"""Bus Radio scenery: the flat, toon-shaded look and the light for each time of day.

Every surface uses one material per colour role (R_<role>): the light it receives is quantised into
three flat bands (shade, base, light) and emitted as is, so the output colours are exactly the palette
(palette.py, taken from the locked sky) with no gradients, no reflections and no tone mapping.
Run inside Blender (render.py calls it); written against Blender 5.3.
"""
import math

import bpy
from mathutils import Vector

import palette
from settings import LAYERS

# Where the light comes from, per lit set. az: 0 = from behind the camera, -90 = from the left (where
# the site's sun rises), +90 = from the right (where it sets). el: height above the horizon.
SUN = {
    'day':     dict(az=-35, el=55),
    'early':   dict(az=-70, el=14),
    'evening': dict(az=70,  el=16),
    'night':   dict(az=25,  el=48),    # moonlight
    'bus':     dict(az=-30, el=50),    # the bus is lit once, neutrally; the site tints it per hour
}
# Shader-to-RGB reads the light a white surface receives: a sun of strength pi gives 1.0 head-on.
# Below SHADE_AT a face is in the shade band, above LIGHT_AT in the light band.
SUN_STRENGTH = math.pi
SHADE_AT, LIGHT_AT = 0.28, 0.86

def setup_render(scene, samples=16):
    """EEVEE, a transparent sky, and colours passed through untouched."""
    scene.render.engine = 'BLENDER_EEVEE'                      # the only EEVEE id in 5.x
    scene.eevee.taa_render_samples = samples                    # flat art needs only edge smoothing
    if hasattr(scene.eevee, 'use_overscan'):
        scene.eevee.use_overscan = True                         # no screen-space edge effects at the seam
        scene.eevee.overscan_size = 0.03
    scene.render.film_transparent = True
    scene.render.filter_size = 1.0                              # crisp edges for a flat look
    scene.render.resolution_percentage = 100
    scene.view_settings.view_transform = 'Standard'             # not AgX/Filmic: the palette must stay exact
    scene.view_settings.look = 'None'
    scene.view_settings.exposure = 0
    scene.view_settings.gamma = 1
    scene.display_settings.display_device = 'sRGB'
    world = scene.world or bpy.data.worlds.new('World')
    scene.world = world
    bg = world.node_tree.nodes.get('Background')
    if bg:
        bg.inputs['Strength'].default_value = 0.0               # no ambient light: shadows are the shade band


def role_material(role):
    """The one material for a colour role, created on first use (build_scene.py calls this)."""
    name = f'R_{role}'
    mat = bpy.data.materials.get(name)
    if mat:
        return mat
    mat = bpy.data.materials.new(name)
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new('ShaderNodeOutputMaterial')
    if role == 'holdout':                                       # bus windows: cut out, so the site's glass shows
        nt.links.new(nt.nodes.new('ShaderNodeHoldout').outputs[0], out.inputs['Surface'])
        return mat
    emit = nt.nodes.new('ShaderNodeEmission')
    emit.name = 'Emit'
    if role in palette.SHEER:                                   # see-through light that fades out at its edges
        _sheer_nodes(nt, emit, out, palette.SHEER[role][2])
        mat.surface_render_method = 'BLENDED'
        return mat
    diffuse = nt.nodes.new('ShaderNodeBsdfDiffuse')
    diffuse.inputs['Color'].default_value = (1, 1, 1, 1)
    to_rgb = nt.nodes.new('ShaderNodeShaderToRGB')
    ramp = nt.nodes.new('ShaderNodeValToRGB')
    ramp.name = 'Bands'
    ramp.color_ramp.interpolation = 'CONSTANT'
    els = ramp.color_ramp.elements
    els[0].position, els[1].position = 0.0, SHADE_AT
    els.new(LIGHT_AT)
    nt.links.new(diffuse.outputs[0], to_rgb.inputs[0])
    nt.links.new(to_rgb.outputs['Color'], ramp.inputs['Factor'])
    nt.links.new(ramp.outputs['Color'], emit.inputs['Color'])
    nt.links.new(emit.outputs[0], out.inputs['Surface'])
    return mat


def _sheer_nodes(nt, emit, out, falloff):
    """Opacity = falloff across the shape x the hour's strength. The shape's own bounding box gives the
    coordinates: 'round' fades from the centre out (a glow), 'down' fades from the top down (a pool of light
    under a lamp), 'flat' is even."""
    L = nt.links
    math_node = lambda op, a=None, b=None, clamp=False: _math(nt, op, a, b, clamp)
    xyz = nt.nodes.new('ShaderNodeSeparateXYZ')
    L.new(nt.nodes.new('ShaderNodeTexCoord').outputs['Generated'], xyz.inputs[0])
    if falloff == 'round':
        cx = math_node('MULTIPLY_ADD', xyz.outputs['X'], 2.0)
        cz = math_node('MULTIPLY_ADD', xyz.outputs['Z'], 2.0)
        for n in (cx, cz):
            n.inputs[2].default_value = -1.0
        r = nt.nodes.new('ShaderNodeCombineXYZ')
        L.new(cx.outputs[0], r.inputs['X'])
        L.new(cz.outputs[0], r.inputs['Z'])
        length = nt.nodes.new('ShaderNodeVectorMath')
        length.operation = 'LENGTH'
        L.new(r.outputs[0], length.inputs[0])
        edge = math_node('SUBTRACT', 1.0, length.outputs['Value'], clamp=True)
        shape = math_node('POWER', edge.outputs[0], 2.0)
    elif falloff == 'down':
        shape = math_node('POWER', xyz.outputs['Z'], 1.6)
    else:
        shape = None
    strength = nt.nodes.new('ShaderNodeValue')
    strength.name = 'Strength'
    alpha = math_node('MULTIPLY', shape.outputs[0] if shape else 1.0, strength.outputs[0])
    clear = nt.nodes.new('ShaderNodeBsdfTransparent')
    mixer = nt.nodes.new('ShaderNodeMixShader')
    L.new(alpha.outputs[0], mixer.inputs['Fac'] if 'Fac' in mixer.inputs else mixer.inputs[0])
    L.new(clear.outputs[0], mixer.inputs[1])
    L.new(emit.outputs[0], mixer.inputs[2])
    L.new(mixer.outputs[0], out.inputs['Surface'])


def _math(nt, op, a, b, clamp):
    n = nt.nodes.new('ShaderNodeMath')
    n.operation = op
    n.use_clamp = clamp
    for i, v in enumerate((a, b)):
        if v is None:
            continue
        if isinstance(v, (int, float)):
            n.inputs[i].default_value = v
        else:
            nt.links.new(v, n.inputs[i])
    return n


def _rgba(c):
    return (*palette.oklch_to_linear(c), 1.0)


def apply_time(lit, tokens, layer=None, flat=False):
    """Recolour every R_ material for one lit set and one layer (each layer has its own haze and its own
    share of moonlight). flat=True: one band only, for the plain flat look (no light and shade)."""
    tok = tokens[lit] if lit in tokens else tokens['day']
    L = LAYERS.get(layer, {})
    haze, moon = L.get('haze', 0.0), L.get('moon', 0.0)
    for mat in bpy.data.materials:
        if not mat.name.startswith('R_'):
            continue
        role = mat.name[2:]
        nt = mat.node_tree
        if role == 'holdout':
            continue
        if role in palette.SHEER:
            colour, alpha = palette.sheer(role, tok)
            nt.nodes['Emit'].inputs['Color'].default_value = _rgba(colour)
            nt.nodes['Strength'].outputs[0].default_value = alpha
            continue
        shade, base, light = palette.lit(role, tok, haze, moon)
        if flat:
            shade = light = base
        els = nt.nodes['Bands'].color_ramp.elements
        els[0].color, els[1].color, els[2].color = _rgba(shade), _rgba(base), _rgba(light)


def set_sun(scene, lit, layer=None):
    """One sun for the whole scene: directional light keeps every tile of a strip lit the same, which a
    point light would not (it would light one tile differently from the next and show the seam)."""
    sun = bpy.data.objects.get('Sun')
    if not sun:
        sun = bpy.data.objects.new('Sun', bpy.data.lights.new('Sun', 'SUN'))
        scene.collection.objects.link(sun)
    sun.data.energy = SUN_STRENGTH
    sun.data.angle = math.radians(1.5)                           # nearly hard shadows: clean toon edges
    p = SUN[lit]
    soft = LAYERS.get(layer, {}).get('soft')                     # distant ranges: no cast shadows
    sun.data.use_shadow = not soft
    # A low side light split every peak into a light and a shade face, which read as stripes. Every hour lights them exactly as the day set does, so their light and shade, and with it their
    # shape, never changes through the day: only their colours follow the sky.
    if soft:
        p = SUN['day']
    az, el = math.radians(p['az']), math.radians(p['el'])
    towards_sun = Vector((math.sin(az) * math.cos(el), -math.cos(az) * math.cos(el), math.sin(el)))
    sun.rotation_euler = towards_sun.to_track_quat('Z', 'Y').to_euler()   # its -Z shines away from the sun
    return sun
