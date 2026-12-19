from reelforge.cli import _caption_place
from reelforge.config import Config
from reelforge.styles import get_style, with_overrides


def test_caption_size_scales_each_style_from_its_own_size():
    impact, minimal = get_style("impact"), get_style("minimal")
    assert with_overrides(impact, scale=1.4).size_frac == round(impact.size_frac * 1.4, 4)
    assert with_overrides(minimal, scale=0.8).size_frac == round(minimal.size_frac * 0.8, 4)
    assert with_overrides(impact, scale=1.4).size_frac > with_overrides(minimal, scale=1.4).size_frac
    assert with_overrides(impact, scale=1.0) is impact
    assert with_overrides(impact, scale=9).size_frac == round(impact.size_frac * 1.6, 4)  # capped


def test_caption_size_option():
    cfg = Config()
    _caption_place(cfg, None, None, "xl")
    assert cfg.caption_scale == 1.4
    _caption_place(cfg, None, None, "m")
    assert cfg.caption_scale is None
