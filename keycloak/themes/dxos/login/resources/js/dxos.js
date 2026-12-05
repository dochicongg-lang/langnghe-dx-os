// SPDX-License-Identifier: Apache-2.0
// Copyright 2026 The Làng Nghề Số contributors
// Nút chỉ có biểu tượng (đăng nhập lại từ đầu, hiện/ẩn mật khẩu) đã có aria-label nhưng chưa có chú giải khi rê chuột: gắn title từ aria-label.
(function () {
  function label(root) {
    root.querySelectorAll("button[aria-label], a[aria-label]").forEach(function (el) {
      var t = el.getAttribute("aria-label");
      if (t && el.getAttribute("title") !== t) el.setAttribute("title", t);
    });
  }
  function start() {
    label(document);
    // nút hiện/ẩn mật khẩu đổi aria-label mỗi lần bấm
    new MutationObserver(function () { label(document); }).observe(document.body, { subtree: true, attributes: true, attributeFilter: ["aria-label"], childList: true });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", start); else start();
})();
// Nền: ảnh hai nghệ nhân ở hai bên, ảnh phố làng nghề ở giữa hòa vào bằng mặt nạ gradient (không có đường cắt cứng). Thiếu ảnh thì chỉ còn gradient của trang.
(function () {
  function bg() {
    if (document.querySelector(".dx-bg")) return;
    var wrap = document.createElement("div");
    wrap.className = "dx-bg";
    wrap.setAttribute("aria-hidden", "true");
    for (var i = 1; i <= 3; i++) {
      var l = document.createElement("div");
      l.className = "dx-bg__layer dx-bg__layer--" + i;
      wrap.appendChild(l);
    }
    document.body.insertBefore(wrap, document.body.firstChild);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", bg); else bg();
})();

// Chữ gợi ý (placeholder) trong ô tên đăng nhập, mật khẩu và tách ô nhập OTP thành 6 ô riêng biệt.
(function () {
  function setupOtpBoxes(el) {
    if (!el || el.getAttribute("data-otp-boxes")) return;
    el.setAttribute("data-otp-boxes", "1");
    el.setAttribute("maxlength", "6");
    el.setAttribute("inputmode", "numeric");
    el.setAttribute("autocomplete", "one-time-code");

    var wrap = el.closest(".pf-v5-c-form-control") || el;
    wrap.classList.add("dx-otp-hidden-wrap");

    var container = document.createElement("div");
    container.className = "dx-otp-boxes";
    if (el.getAttribute("aria-invalid") === "true") container.classList.add("is-invalid");
    container.setAttribute("role", "group");
    container.setAttribute("aria-label", "Mã xác thực 6 chữ số");

    var boxes = [];
    var initDigits = (el.value || "").replace(/\D/g, "").slice(0, 6);

    function sync() {
      el.value = boxes.map(function (b) { return b.value; }).join("");
      el.dispatchEvent(new Event("input", { bubbles: true }));
      el.dispatchEvent(new Event("change", { bubbles: true }));
    }

    function fillFrom(startIdx, text) {
      var digits = (text || "").replace(/\D/g, "");
      if (!digits) return;
      for (var k = 0; k < digits.length && startIdx + k < 6; k++) {
        boxes[startIdx + k].value = digits[k];
      }
      var nextIdx = Math.min(startIdx + digits.length, 5);
      boxes[nextIdx].focus();
      boxes[nextIdx].select();
      sync();
    }

    for (var i = 0; i < 6; i++) {
      (function (idx) {
        var box = document.createElement("input");
        box.type = "text";
        box.inputMode = "numeric";
        box.maxLength = 6;
        box.autocomplete = idx === 0 ? "one-time-code" : "off";
        box.className = "dx-otp-box";
        box.setAttribute("aria-label", "Chữ số " + (idx + 1));
        if (initDigits[idx]) box.value = initDigits[idx];

        box.addEventListener("focus", function () { box.select(); });
        box.addEventListener("input", function () {
          var digits = box.value.replace(/\D/g, "");
          if (digits.length > 1) {
            fillFrom(idx, digits);
            return;
          }
          box.value = digits;
          sync();
          if (digits && idx < 5) boxes[idx + 1].focus();
        });
        box.addEventListener("keydown", function (e) {
          if (e.key === "Backspace" && !box.value && idx > 0) {
            e.preventDefault();
            boxes[idx - 1].value = "";
            boxes[idx - 1].focus();
            sync();
          } else if (e.key === "ArrowLeft" && idx > 0) {
            e.preventDefault();
            boxes[idx - 1].focus();
          } else if (e.key === "ArrowRight" && idx < 5) {
            e.preventDefault();
            boxes[idx + 1].focus();
          }
        });
        box.addEventListener("paste", function (e) {
          var clip = (e.clipboardData || window.clipboardData).getData("text");
          var digits = (clip || "").replace(/\D/g, "").slice(0, 6);
          if (!digits) return;
          e.preventDefault();
          fillFrom(digits.length >= 6 ? 0 : idx, digits);
        });

        boxes.push(box);
        container.appendChild(box);
      })(i);
    }

    wrap.parentNode.insertBefore(container, wrap.nextSibling);

    var lbl = document.querySelector('label[for="' + el.id + '"]');
    if (lbl) {
      lbl.addEventListener("click", function (e) {
        e.preventDefault();
        var firstEmpty = boxes.find(function (b) { return !b.value; }) || boxes[0];
        firstEmpty.focus();
      });
    }
  }

  function ph() {
    var u = document.getElementById("username");
    if (u && !u.getAttribute("placeholder")) u.setAttribute("placeholder", "Nhập tên đăng nhập");
    var p = document.getElementById("password");
    if (p && !p.getAttribute("placeholder")) p.setAttribute("placeholder", "Nhập mật khẩu");
    ["totp", "otp"].forEach(function (id) {
      setupOtpBoxes(document.getElementById(id));
    });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", ph); else ph();
})();

// Thông báo có hai câu: mỗi câu một dòng (câu ngắn thì không bị bẻ giữa chừng).
(function () {
  function split() {
    document.querySelectorAll("[id^=input-error], .pf-v5-c-alert__title").forEach(function (el) {
      if (el.getAttribute("data-split")) return;
      var txt = (el.textContent || "").trim();
      var m = txt.match(/^(.+?[.!?])\s+(.+[.!?])$/);
      if (!m) return;
      var target = el.querySelector(".pf-v5-c-helper-text__item-text") || el;
      if (target.children.length) return;
      target.textContent = "";
      [m[1], m[2]].forEach(function (s) {
        var d = document.createElement("span");
        d.style.display = "block";
        d.textContent = s;
        target.appendChild(d);
      });
      el.setAttribute("data-split", "1");
    });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", split); else split();
})();

// Di chuyển lỗi đăng nhập chung ([id^=input-error]) xuống dưới cùng biểu mẫu cho gọn mắt.
(function () {
  function relocateError() {
    var form = document.getElementById("kc-form-login") || document.getElementById("kc-totp-settings-form") || document.getElementById("kc-otp-login-form");
    var err = document.querySelector("[id^=input-error]");
    var user = document.getElementById("username");
    if (!form || !err) return;
    if (err.getAttribute("data-relocated")) return;
    err.classList.add("dx-login-error");
    err.setAttribute("data-relocated", "1");
    form.appendChild(err);
    if (user) {
      user.removeAttribute("aria-invalid");
      var wrap = user.closest(".pf-v5-c-form-control");
      if (wrap) {
        var util = wrap.querySelector(".pf-v5-c-form-control__utilities");
        if (util) util.style.display = "none";
      }
    }
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", relocateError); else relocateError();
})();
