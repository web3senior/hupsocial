// SPDX-License-Identifier: MIT
pragma solidity ^0.8.35;

import { TestBase } from "../shared/TestVm.sol";
import { MockERC20 } from "./Mocks.sol";
import { HupStockRouter } from "../../v2/Extensions/HupStockRouter.sol";

interface ISwapCallback {
  function uniswapV3SwapCallback(int256 amount0Delta, int256 amount1Delta, bytes calldata data) external;
}

/// @dev Aerodrome CL factory shape: pools registered by (sorted pair, tick spacing).
contract MockCLFactory {
  mapping(bytes32 => address) internal pools;

  function setPool(address a, address b, int24 tickSpacing, address pool) external {
    (address t0, address t1) = a < b ? (a, b) : (b, a);
    pools[keccak256(abi.encode(t0, t1, tickSpacing))] = pool;
  }

  function getPool(address a, address b, int24 tickSpacing) external view returns (address) {
    (address t0, address t1) = a < b ? (a, b) : (b, a);
    return pools[keccak256(abi.encode(t0, t1, tickSpacing))];
  }
}

/**
 * @dev A CL pool at a fixed price (token1 per token0 = num/den), with the real pool's money flow:
 *      it sends the output first, calls back for the input, then checks it was paid.
 */
contract MockCLPool {
  MockERC20 public immutable token0;
  MockERC20 public immutable token1;
  uint256 public immutable num;
  uint256 public immutable den;

  constructor(MockERC20 a, MockERC20 b, uint256 num_, uint256 den_) {
    (token0, token1) = address(a) < address(b) ? (a, b) : (b, a);
    // The price is given as `b per a`; flip it when the sort put b first
    (num, den) = address(a) < address(b) ? (num_, den_) : (den_, num_);
  }

  function swap(address recipient, bool zeroForOne, int256 amountSpecified, uint160, bytes calldata data)
    external
    returns (int256 amount0, int256 amount1)
  {
    uint256 amountIn = uint256(amountSpecified);
    if (zeroForOne) {
      uint256 out = (amountIn * num) / den;
      token1.transfer(recipient, out);
      uint256 before = token0.balanceOf(address(this));
      amount0 = int256(amountIn);
      amount1 = -int256(out);
      ISwapCallback(msg.sender).uniswapV3SwapCallback(amount0, amount1, data);
      require(token0.balanceOf(address(this)) >= before + amountIn, "IIA");
    } else {
      uint256 out = (amountIn * den) / num;
      token0.transfer(recipient, out);
      uint256 before = token1.balanceOf(address(this));
      amount0 = -int256(out);
      amount1 = int256(amountIn);
      ISwapCallback(msg.sender).uniswapV3SwapCallback(amount0, amount1, data);
      require(token1.balanceOf(address(this)) >= before + amountIn, "IIA");
    }
  }
}

/// @dev A pool that runs dry halfway: takes only half the input, as a CL pool out of liquidity would.
contract HalfFillPool {
  MockERC20 public immutable token0;
  MockERC20 public immutable token1;

  constructor(MockERC20 a, MockERC20 b) {
    (token0, token1) = address(a) < address(b) ? (a, b) : (b, a);
  }

  function swap(address recipient, bool zeroForOne, int256 amountSpecified, uint160, bytes calldata data) external returns (int256 amount0, int256 amount1) {
    uint256 half = uint256(amountSpecified) / 2;
    (zeroForOne ? token1 : token0).transfer(recipient, half);
    (amount0, amount1) = zeroForOne ? (int256(half), -int256(half)) : (-int256(half), int256(half));
    ISwapCallback(msg.sender).uniswapV3SwapCallback(amount0, amount1, data);
  }
}

/// @dev Stands in for a Universal Profile: a smart contract account trading through the router.
contract ContractAccount {
  function trade(HupStockRouter router, MockERC20 tokenIn, address[] calldata tokens, int24[] calldata spacings, uint256 amountIn)
    external
    returns (uint256)
  {
    tokenIn.approve(address(router), amountIn);
    return router.swapExactIn(tokens, spacings, amountIn, 0, address(this), block.timestamp);
  }
}

contract HupStockRouterTest is TestBase {
  HupStockRouter internal router;
  MockCLFactory internal factory;
  MockERC20 internal usdc;
  MockERC20 internal stock;
  MockERC20 internal weth;
  MockCLPool internal usdcStock;
  MockCLPool internal usdcWeth;
  MockCLPool internal wethStock;

  address internal owner = address(0x0A11);
  address internal treasury = address(0x7EA5);
  address internal alice = address(0xA11CE);

  int24 internal constant TS = 10;
  uint16 internal constant FEE_BPS = 25;

  function setUp() public {
    usdc = new MockERC20();
    stock = new MockERC20();
    weth = new MockERC20();
    factory = new MockCLFactory();

    // 1 stock = 200 USDC, 1 WETH = 4000 USDC, so 1 WETH = 20 stock
    usdcStock = new MockCLPool(usdc, stock, 1, 200);
    usdcWeth = new MockCLPool(usdc, weth, 1, 4000);
    wethStock = new MockCLPool(weth, stock, 20, 1);
    factory.setPool(address(usdc), address(stock), TS, address(usdcStock));
    factory.setPool(address(usdc), address(weth), TS, address(usdcWeth));
    factory.setPool(address(weth), address(stock), TS, address(wethStock));
    for (uint256 i = 0; i < 3; i++) {
      address pool = i == 0 ? address(usdcStock) : i == 1 ? address(usdcWeth) : address(wethStock);
      usdc.mint(pool, 1e30);
      stock.mint(pool, 1e30);
      weth.mint(pool, 1e30);
    }

    address[] memory feeTokens = new address[](1);
    feeTokens[0] = address(usdc);
    router = new HupStockRouter(address(factory), owner, treasury, FEE_BPS, feeTokens);

    usdc.mint(alice, 10_000e18);
    stock.mint(alice, 100e18);
  }

  function _path(address a, address b) internal pure returns (address[] memory tokens, int24[] memory spacings) {
    tokens = new address[](2);
    tokens[0] = a;
    tokens[1] = b;
    spacings = new int24[](1);
    spacings[0] = TS;
  }

  function test_buyTakesFeeFromStablecoinInput() public {
    (address[] memory tokens, int24[] memory spacings) = _path(address(usdc), address(stock));
    vm.startPrank(alice);
    usdc.approve(address(router), 1000e18);
    uint256 out = router.swapExactIn(tokens, spacings, 1000e18, 0, alice, block.timestamp);
    vm.stopPrank();

    uint256 fee = (1000e18 * uint256(FEE_BPS)) / 10_000;
    assertEq(usdc.balanceOf(treasury), fee, "fee in USDC to treasury");
    assertEq(out, (1000e18 - fee) / 200, "stock for the rest at the pool price");
    assertEq(stock.balanceOf(alice), 100e18 + out, "stock to the trader");
    assertEq(usdc.balanceOf(address(router)), 0, "router keeps no USDC");
    assertEq(stock.balanceOf(address(router)), 0, "router keeps no stock");
  }

  function test_sellTakesFeeFromStablecoinOutput() public {
    (address[] memory tokens, int24[] memory spacings) = _path(address(stock), address(usdc));
    vm.startPrank(alice);
    stock.approve(address(router), 10e18);
    uint256 out = router.swapExactIn(tokens, spacings, 10e18, 0, alice, block.timestamp);
    vm.stopPrank();

    uint256 gross = 10e18 * 200;
    uint256 fee = (gross * uint256(FEE_BPS)) / 10_000;
    assertEq(usdc.balanceOf(treasury), fee, "fee taken in USDC, never in stock");
    assertEq(stock.balanceOf(treasury), 0, "no stock to the treasury");
    assertEq(out, gross - fee, "trader gets the rest");
  }

  function test_multiHopThroughWeth() public {
    address[] memory tokens = new address[](3);
    tokens[0] = address(usdc);
    tokens[1] = address(weth);
    tokens[2] = address(stock);
    int24[] memory spacings = new int24[](2);
    spacings[0] = TS;
    spacings[1] = TS;

    vm.startPrank(alice);
    usdc.approve(address(router), 4000e18);
    uint256 out = router.swapExactIn(tokens, spacings, 4000e18, 0, alice, block.timestamp);
    vm.stopPrank();

    uint256 afterFee = 4000e18 - (4000e18 * uint256(FEE_BPS)) / 10_000;
    assertEq(out, ((afterFee / 4000) * 20), "USDC -> WETH -> stock at both pools' prices");
    assertEq(weth.balanceOf(address(router)), 0, "nothing left mid-path");
  }

  function test_quoteMatchesSwap() public {
    (address[] memory tokens, int24[] memory spacings) = _path(address(usdc), address(stock));
    (uint256 quoted, uint256 quotedFee) = router.quoteExactIn(tokens, spacings, 500e18);

    vm.startPrank(alice);
    usdc.approve(address(router), 500e18);
    uint256 out = router.swapExactIn(tokens, spacings, 500e18, 0, alice, block.timestamp);
    vm.stopPrank();

    assertEq(quoted, out, "quote equals the executed output");
    assertEq(quotedFee, usdc.balanceOf(treasury), "quote names the fee taken");
  }

  function test_revertsBelowMinimumOutput() public {
    (address[] memory tokens, int24[] memory spacings) = _path(address(usdc), address(stock));
    vm.startPrank(alice);
    usdc.approve(address(router), 1000e18);
    vm.expectRevert();
    router.swapExactIn(tokens, spacings, 1000e18, 6e18, alice, block.timestamp);
    vm.stopPrank();
  }

  function test_revertsAfterDeadline() public {
    (address[] memory tokens, int24[] memory spacings) = _path(address(usdc), address(stock));
    vm.warp(1000);
    vm.startPrank(alice);
    usdc.approve(address(router), 1000e18);
    vm.expectRevert(HupStockRouter.Expired.selector);
    router.swapExactIn(tokens, spacings, 1000e18, 0, alice, 999);
    vm.stopPrank();
  }

  function test_revertsForPoolTheFactoryDoesNotKnow() public {
    MockERC20 other = new MockERC20();
    (address[] memory tokens, int24[] memory spacings) = _path(address(usdc), address(other));
    vm.startPrank(alice);
    usdc.approve(address(router), 1e18);
    vm.expectRevert();
    router.swapExactIn(tokens, spacings, 1e18, 0, alice, block.timestamp);
    vm.stopPrank();
  }

  function test_revertsOnMalformedPath() public {
    address[] memory tokens = new address[](2);
    tokens[0] = address(usdc);
    tokens[1] = address(usdc);
    int24[] memory spacings = new int24[](1);
    spacings[0] = TS;
    vm.prank(alice);
    vm.expectRevert(HupStockRouter.BadPath.selector);
    router.swapExactIn(tokens, spacings, 1e18, 0, alice, block.timestamp);
  }

  function test_callbackRejectsAnyoneButTheExpectedPool() public {
    usdc.mint(address(router), 5e18);
    vm.prank(address(usdcStock));
    vm.expectRevert(HupStockRouter.UnexpectedCallback.selector);
    router.uniswapV3SwapCallback(5e18, 0, abi.encode(address(usdc), true));
  }

  function test_contractAccountCanTrade() public {
    ContractAccount account = new ContractAccount();
    usdc.mint(address(account), 1000e18);
    (address[] memory tokens, int24[] memory spacings) = _path(address(usdc), address(stock));
    uint256 out = account.trade(router, usdc, tokens, spacings, 1000e18);
    assertTrue(out > 0, "a smart contract account gets its stock");
    assertEq(stock.balanceOf(address(account)), out, "credited to the calling contract, not tx.origin");
  }

  function test_feeIsCappedAndOwnerOnly() public {
    vm.prank(alice);
    vm.expectRevert(HupStockRouter.NotOwner.selector);
    router.setFee(10, alice);

    vm.prank(owner);
    vm.expectRevert(HupStockRouter.FeeTooHigh.selector);
    router.setFee(101, treasury);

    vm.prank(owner);
    router.setFee(0, treasury);
    (address[] memory tokens, int24[] memory spacings) = _path(address(usdc), address(stock));
    vm.startPrank(alice);
    usdc.approve(address(router), 200e18);
    router.swapExactIn(tokens, spacings, 200e18, 0, alice, block.timestamp);
    vm.stopPrank();
    assertEq(usdc.balanceOf(treasury), 0, "a zero fee takes nothing");
  }

  function test_partialFillRevertsSoNothingIsStranded() public {
    MockERC20 thin = new MockERC20();
    HalfFillPool pool = new HalfFillPool(usdc, thin);
    thin.mint(address(pool), 1e30);
    factory.setPool(address(usdc), address(thin), TS, address(pool));
    (address[] memory tokens, int24[] memory spacings) = _path(address(usdc), address(thin));

    vm.startPrank(alice);
    usdc.approve(address(router), 100e18);
    vm.expectRevert();
    router.swapExactIn(tokens, spacings, 100e18, 0, alice, block.timestamp);
    vm.stopPrank();
    assertEq(usdc.balanceOf(address(router)), 0, "no input left stranded in the router");
    assertEq(usdc.balanceOf(alice), 10_000e18, "the trader keeps everything");
  }

  function test_sweepReturnsStrayTokensToOwnerChoice() public {
    usdc.mint(address(router), 7e18);
    vm.prank(owner);
    router.sweep(address(usdc), owner);
    assertEq(usdc.balanceOf(owner), 7e18, "stray tokens recovered");
  }
}
