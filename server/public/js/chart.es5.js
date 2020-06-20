"use strict";

function _instanceof(left, right) { if (right != null && typeof Symbol !== "undefined" && right[Symbol.hasInstance]) { return !!right[Symbol.hasInstance](left); } else { return left instanceof right; } }

function _slicedToArray(arr, i) { return _arrayWithHoles(arr) || _iterableToArrayLimit(arr, i) || _nonIterableRest(); }

function _nonIterableRest() { throw new TypeError("Invalid attempt to destructure non-iterable instance"); }

function _iterableToArrayLimit(arr, i) { if (!(Symbol.iterator in Object(arr) || Object.prototype.toString.call(arr) === "[object Arguments]")) { return; } var _arr = []; var _n = true; var _d = false; var _e = undefined; try { for (var _i = arr[Symbol.iterator](), _s; !(_n = (_s = _i.next()).done); _n = true) { _arr.push(_s.value); if (i && _arr.length === i) break; } } catch (err) { _d = true; _e = err; } finally { try { if (!_n && _i["return"] != null) _i["return"](); } finally { if (_d) throw _e; } } return _arr; }

function _arrayWithHoles(arr) { if (Array.isArray(arr)) return arr; }

function _classCallCheck(instance, Constructor) { if (!_instanceof(instance, Constructor)) { throw new TypeError("Cannot call a class as a function"); } }

function _defineProperties(target, props) { for (var i = 0; i < props.length; i++) { var descriptor = props[i]; descriptor.enumerable = descriptor.enumerable || false; descriptor.configurable = true; if ("value" in descriptor) descriptor.writable = true; Object.defineProperty(target, descriptor.key, descriptor); } }

function _createClass(Constructor, protoProps, staticProps) { if (protoProps) _defineProperties(Constructor.prototype, protoProps); if (staticProps) _defineProperties(Constructor, staticProps); return Constructor; }

function _defineProperty(obj, key, value) { if (key in obj) { Object.defineProperty(obj, key, { value: value, enumerable: true, configurable: true, writable: true }); } else { obj[key] = value; } return obj; }

var LineChart = /*#__PURE__*/function () {
  /**
   * Construct with the given `config`.
   */
  function LineChart(config) {
    _classCallCheck(this, LineChart);

    _defineProperty(this, "defaults", {
      // target element or selector to contain the svg
      target: "#chart",
      // width of chart
      width: 550,
      // height of chart
      height: 170,
      // margin
      margin: {
        top: 15,
        right: 0,
        bottom: 35,
        left: 60
      },
      // axis padding
      axisPadding: 5,
      // axis tick size
      tickSize: 0,
      // number of x-axis ticks
      xTicks: 5,
      // number of y-axis ticks
      yTicks: 3,
      // nice round values for axis
      nice: false,
      // line interpolation
      interpolate: "curveBasis"
    });

    this.set(config);
    this.init();
  }

  _createClass(LineChart, [{
    key: "set",

    /**
     * Set configuration options.
     */
    value: function set(config) {
      Object.assign(this, this.defaults, config);
    }
    /**
     * Dimensions without margin.
     */

  }, {
    key: "dimensions",
    value: function dimensions() {
      var width = this.width,
          height = this.height,
          margin = this.margin;
      var w = width - margin.left - margin.right;
      var h = height - margin.top - margin.bottom;
      return [w, h];
    }
    /**
     * Initialize the chart.
     */

  }, {
    key: "init",
    value: function init() {
      var _this = this;

      var target = this.target,
          width = this.width,
          height = this.height,
          margin = this.margin,
          axisPadding = this.axisPadding,
          interpolate = this.interpolate;
      var tickSize = this.tickSize,
          xTicks = this.xTicks,
          yTicks = this.yTicks;

      var _this$dimensions = this.dimensions(),
          _this$dimensions2 = _slicedToArray(_this$dimensions, 2),
          w = _this$dimensions2[0],
          h = _this$dimensions2[1];

      this.chart = d3.select(target).attr("width", width).attr("height", height).append("g").attr("transform", "translate(".concat(margin.left, ", ").concat(margin.top, ")"));
      this.x = d3.scaleTime().range([0, w]);
      this.y = d3.scaleLinear().range([h, 0]);
      this.xAxis = d3.axisBottom().scale(this.x).ticks(xTicks).tickPadding(8).tickSize(tickSize);
      this.yAxis = d3.axisLeft().scale(this.y).ticks(yTicks).tickPadding(8).tickSize(tickSize);
      this.chart.append("g").attr("class", "x axis").attr("transform", "translate(0, ".concat(h + axisPadding, ")")).call(this.xAxis);
      this.chart.append("g").attr("class", "y axis").attr("transform", "translate(".concat(-axisPadding, ", 0)")).call(this.yAxis);
      this.line = d3.line().x(function (d) {
        return _this.x(d.time);
      }).y(function (d) {
        return _this.y(d.value);
      }).curve(d3[interpolate]);
      this.chart.append("path").attr("class", "line");
    }
    /**
     * Render axis.
     */

  }, {
    key: "renderAxis",
    value: function renderAxis(data, options) {
      var chart = this.chart,
          x = this.x,
          y = this.y,
          xAxis = this.xAxis,
          yAxis = this.yAxis,
          nice = this.nice;
      var xd = x.domain(d3.extent(data, function (d) {
        return d.time;
      }));
      var yd = y.domain(d3.extent(data, function (d) {
        return d.value;
      }));

      if (nice) {
        xd.nice();
        yd.nice();
      }

      var c = options.animate ? chart.transition() : chart;
      c.select(".x.axis").call(xAxis);
      c.select(".y.axis").call(yAxis);
    }
    /**
     * Render columns.
     */

  }, {
    key: "renderCols",
    value: function renderCols(data) {
      var chart = this.chart,
          x = this.x,
          y = this.y;

      var _this$dimensions3 = this.dimensions(),
          _this$dimensions4 = _slicedToArray(_this$dimensions3, 2),
          w = _this$dimensions4[0],
          h = _this$dimensions4[1];

      var column = chart.selectAll(".column").data(data); // enter

      column.enter().append("rect").attr("class", "column"); // update

      column.attr("width", 1).attr("height", function (d) {
        return h;
      }).attr("x", function (d) {
        return x(d.time);
      }).attr("y", 0); // exit

      column.exit().remove();
    }
    /**
     * Render line.
     */

  }, {
    key: "renderLine",
    value: function renderLine(data) {
      var chart = this.chart.transition();
      var line = this.line;
      chart.select(".line").attr("d", line(data)); // hack: fixes order

      chart.node().appendChild(chart.select(".line").node());
    }
    /**
     * Render the chart against the given `data`.
     */

  }, {
    key: "render",
    value: function render(data) {
      var options = arguments.length > 1 && arguments[1] !== undefined ? arguments[1] : {};
      this.renderAxis(data, options);
      this.renderCols(data, options);
      this.renderLine(data, options);
    }
    /**
     * Update the chart against the given `data`.
     */

  }, {
    key: "update",
    value: function update(data) {
      this.render(data, {
        animate: true
      });
    }
  }]);

  return LineChart;
}();
/**
 * Zeroed margin.
 */


var zeroMargin = {
  top: 0,
  right: 0,
  bottom: 0,
  left: 0
};
/**
 * BarChart.
 */

var BarChart = /*#__PURE__*/function () {
  /**
   * Construct with the given `config`.
   */
  function BarChart(config) {
    _classCallCheck(this, BarChart);

    _defineProperty(this, "defaults", {
      // target element or selector to contain the svg
      target: "#chart",
      // width of chart
      width: 500,
      // height of chart
      height: 130,
      // margin
      margin: {
        top: 15,
        right: 10,
        bottom: 35,
        left: 60
      },
      // enable axis
      axis: true,
      // axis padding
      axisPadding: 5,
      // axis tick size
      tickSize: 10,
      // padding between bars
      barPadding: 13,
      // nice round values for axis
      nice: false,
      // custom x domain
      xDomain: null,
      // custom y domain
      yDomain: null,
      // color range
      color: null,
      // color interpolation
      colorInterpolate: d3.interpolateHcl,
      // easing function for transitions
      ease: "easeLinear",
      // type of bar: rounded-rect, rect
      type: "rounded",
      // mouseover callback for tooltips or value display
      mouseover: function mouseover(_) {},
      // mouseout callback for tooltips or value display
      mouseout: function mouseout(_) {}
    });

    this.set(config);
    if (!this.axis) this.margin = zeroMargin;
    this.init();
  }

  _createClass(BarChart, [{
    key: "set",

    /**
     * Set configuration options.
     */
    value: function set(config) {
      Object.assign(this, this.defaults, config);
    }
    /**
     * Dimensions without margin.
     */

  }, {
    key: "dimensions",
    value: function dimensions() {
      var width = this.width,
          height = this.height,
          margin = this.margin;
      var w = width - margin.left - margin.right;
      var h = height - margin.top - margin.bottom;
      return [w, h];
    }
    /**
     * Handle mouseover.
     */

  }, {
    key: "onMouseOver",
    value: function onMouseOver() {
      var m = d3.mouse(this.chart.node());
      var x = this.x.invert(m[0]);
      var i = this.xBisect(this.data, x, 1);
      var data = this.data[i - 1];
      this.mouseover(data);
    }
    /**
     * Handle mouseleave.
     */

  }, {
    key: "onMouseLeave",
    value: function onMouseLeave() {
      this.mouseout();
    }
    /**
     * Initialize the chart.
     */

  }, {
    key: "init",
    value: function init() {
      var _this2 = this;

      var target = this.target,
          width = this.width,
          height = this.height,
          margin = this.margin,
          axisPadding = this.axisPadding,
          tickSize = this.tickSize,
          axis = this.axis;
      var color = this.color,
          colorInterpolate = this.colorInterpolate;

      var _this$dimensions5 = this.dimensions(),
          _this$dimensions6 = _slicedToArray(_this$dimensions5, 2),
          w = _this$dimensions6[0],
          h = _this$dimensions6[1];

      this.chart = d3.select(target).attr("width", width).attr("height", height).append("g").attr("transform", "translate(".concat(margin.left, ", ").concat(margin.top, ")")).on("mouseover", function (_) {
        return _this2.onMouseOver();
      }).on("mouseleave", function (_) {
        return _this2.onMouseLeave();
      });

      if (color) {
        this.color = d3.scaleLinear().interpolate(colorInterpolate).range(color);
      }

      this.x = d3.scaleTime().range([0, w]);
      this.y = d3.scaleLinear().range([h, 0]);
      this.xAxis = d3.axisBottom().scale(this.x).ticks(5).tickPadding(8).tickSize(tickSize);
      this.yAxis = d3.axisLeft().scale(this.y).ticks(3).tickPadding(8).tickSize(tickSize);

      if (axis) {
        this.chart.append("g").attr("class", "x axis").attr("transform", "translate(0, ".concat(h + axisPadding, ")")).call(this.xAxis);
        this.chart.append("g").attr("class", "y axis").attr("transform", "translate(".concat(-axisPadding, ", 0)")).call(this.yAxis);
      }

      this.xBisect = d3.bisector(function (d) {
        return d.bin;
      }).left;
      this.ease = d3[this.ease];
    }
    /**
     * Render axis.
     */

  }, {
    key: "renderAxis",
    value: function renderAxis(data, options) {
      var chart = this.chart,
          x = this.x,
          y = this.y,
          xAxis = this.xAxis,
          yAxis = this.yAxis,
          nice = this.nice,
          t = this.t,
          color = this.color,
          xDomain = this.xDomain,
          yDomain = this.yDomain;
      var yExtent = yDomain || d3.extent(data, function (d) {
        return d.value;
      });
      var xd = x.domain(xDomain || d3.extent(data, function (d) {
        return d.bin;
      }));
      var yd = y.domain([yExtent[0], Math.max(yExtent[1], 10)]);
      if (color) color.domain(yExtent);

      if (nice) {
        xd.nice();
        yd.nice();
      }

      var c = chart.transition(t);
      c.select(".x.axis").call(xAxis);
      c.select(".y.axis").call(yAxis);
    }
    /**
     * Render bars.
     */

  }, {
    key: "renderBars",
    value: function renderBars(data, _ref) {
      var animate = _ref.animate;
      var chart = this.chart,
          x = this.x,
          y = this.y,
          t = this.t,
          barPadding = this.barPadding,
          type = this.type,
          color = this.color;

      var _this$dimensions7 = this.dimensions(),
          _this$dimensions8 = _slicedToArray(_this$dimensions7, 2),
          w = _this$dimensions8[0],
          h = _this$dimensions8[1];

      var width = w / data.length;
      var barWidth = width - barPadding;
      if (barWidth < 1) throw new Error("BarChart is too small for the amount of data provided");
      var column = chart.selectAll(".column").data(data);
      column.enter() // enter
      .append("rect").attr("class", "column").merge(column) // update
      .transition(t).attr("x", function (d) {
        return x(d.bin);
      }).attr("rx", type == "rounded" ? barWidth / 2 : 0).attr("ry", type == "rounded" ? barWidth / 2 : 0).attr("width", barWidth).attr("height", h); // exit

      column.exit().remove();
      var bar = chart.selectAll(".bar").data(data);
      bar.enter() // enter
      .append("rect").attr("class", "bar").merge(bar) // update
      .transition(t).attr("x", function (d) {
        return x(d.bin);
      }).attr("y", function (d) {
        return y(d.value);
      }).attr("rx", type == "rounded" ? barWidth / 2 : 0).attr("ry", type == "rounded" ? barWidth / 2 : 0).attr("width", barWidth).attr("height", function (d) {
        return h - y(d.value);
      });
      if (color) bar.style("fill", function (d) {
        return color(d.value);
      }); // exit

      bar.exit().remove();
      var overlay = chart.selectAll(".overlay").data(data); // enter

      overlay.enter().append("rect").attr("class", "overlay"); // update

      overlay.attr("x", function (d) {
        return x(d.bin);
      }).attr("width", width).attr("height", h).style("fill", "transparent"); // exit

      overlay.exit().remove();
    }
    /**
     * Render the chart against the given `data` which should be
     * an array of objects with `bin` and `value` properties.
     */

  }, {
    key: "render",
    value: function render(data) {
      var options = arguments.length > 1 && arguments[1] !== undefined ? arguments[1] : {};
      this.data = data;
      this.t = d3.transition().duration(options.animate ? 300 : 0).ease(this.ease);
      this.renderAxis(data, options);
      this.renderBars(data, options);
    }
    /**
     * Update the chart against the given `data`.
     */

  }, {
    key: "update",
    value: function update(data) {
      var options = arguments.length > 1 && arguments[1] !== undefined ? arguments[1] : {
        animate: true
      };
      this.render(data, options);
    }
  }]);

  return BarChart;
}();